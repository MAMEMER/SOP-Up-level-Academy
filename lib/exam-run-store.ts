import "server-only";
import { gradeWritten } from "./exam-ai.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Query } from "firebase-admin/firestore";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { isGraded, isExpired, monthlyThreshold, defaultPassRules, savedPassRules, type ExamPassRules } from "./exam-run.ts";
import type { ExamAttempt, ExamSet } from "./exam-run.ts";

// ข้อสอบออนไลน์ — ชุดข้อสอบ (sop_exam_sets) + การทำข้อสอบของแต่ละคน (sop_exam_attempts, รอบแรกใช้ id เดิม รอบถัดไปต่อท้ายด้วยเลขรอบ).
// เขียนด้วย service account เหมือน exam-bank-store. ไม่ผูก KPI / เงินเดือน.

export const EXAM_SETS_COLLECTION = "sop_exam_sets";
export const EXAM_ATTEMPTS_COLLECTION = "sop_exam_attempts";

const LOCAL_STORE = join(process.cwd(), ".data", "exam-run.json");
const runningOnVercel = Boolean(process.env.VERCEL);

type LocalData = { rules?: ExamPassRules; sets: ExamSet[]; attempts: ExamAttempt[] };

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

function requireWritable() {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("exam_run_storage_unavailable");
  return mode;
}

async function readLocal(): Promise<LocalData> {
  try {
    const data = JSON.parse(await readFile(LOCAL_STORE, "utf8")) as Partial<LocalData>;
    return { rules: data.rules, sets: data.sets || [], attempts: data.attempts || [] };
  } catch {
    return { sets: [], attempts: [] };
  }
}

async function writeLocal(data: LocalData) {
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify(data, null, 2), "utf8");
}

/** Firestore rejects undefined. */
const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const rulesDoc = () => adminDb().collection("sop_exam_config").doc("pass_rules");

export async function fetchPassRules(): Promise<ExamPassRules> {
  try {
    const mode = storageMode();
    const raw = mode === "firestore" ? (await rulesDoc().get()).data()
      : mode === "local-file" ? (await readLocal()).rules : undefined;
    return savedPassRules(raw);
  } catch (error) {
    console.error("exam_pass_rules_read_failed", error);
    return defaultPassRules();
  }
}

export async function savePassRules(rules: ExamPassRules) {
  if (requireWritable() === "firestore") {
    await rulesDoc().set(clean(rules));
    return;
  }
  await writeLocal({ ...await readLocal(), rules });
}

/* ---------------- sets ---------------- */

export async function fetchSets(): Promise<ExamSet[]> {
  const mode = storageMode();
  let rows: ExamSet[] = [];
  if (mode === "firestore") {
    const snap = await adminDb().collection(EXAM_SETS_COLLECTION).get();
    rows = snap.docs.map((doc) => ({ ...(doc.data() as ExamSet), id: doc.id }));
  } else if (mode === "local-file") {
    rows = (await readLocal()).sets;
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchSet(id: string): Promise<ExamSet | null> {
  if (!id) return null;
  const mode = storageMode();
  if (mode === "firestore") {
    const doc = await adminDb().collection(EXAM_SETS_COLLECTION).doc(id).get();
    return doc.exists ? { ...(doc.data() as ExamSet), id: doc.id } : null;
  }
  if (mode === "local-file") return (await readLocal()).sets.find((s) => s.id === id) || null;
  return null;
}

export async function saveSet(set: ExamSet): Promise<void> {
  const mode = requireWritable();
  if (mode === "firestore") {
    await adminDb().collection(EXAM_SETS_COLLECTION).doc(set.id).set(clean(set));
    return;
  }
  const data = await readLocal();
  await writeLocal({ ...data, sets: [...data.sets.filter((s) => s.id !== set.id), clean(set)] });
}

/* ---------------- attempts ---------------- */

export async function fetchAttempts(filter: { setId?: string; staffCode?: string } = {}): Promise<ExamAttempt[]> {
  const mode = storageMode();
  if (mode === "firestore") {
    let query: Query = adminDb().collection(EXAM_ATTEMPTS_COLLECTION);
    if (filter.setId) query = query.where("setId", "==", filter.setId);
    if (filter.staffCode) query = query.where("staffCode", "==", filter.staffCode);
    const snap = await query.get();
    return snap.docs.map((doc) => ({ ...(doc.data() as ExamAttempt), id: doc.id }));
  }
  if (mode === "local-file") {
    return (await readLocal()).attempts.filter(
      (a) => (!filter.setId || a.setId === filter.setId) && (!filter.staffCode || a.staffCode === filter.staffCode)
    );
  }
  return [];
}

export async function fetchAttempt(id: string): Promise<ExamAttempt | null> {
  const mode = storageMode();
  if (mode === "firestore") {
    const doc = await adminDb().collection(EXAM_ATTEMPTS_COLLECTION).doc(id).get();
    return doc.exists ? { ...(doc.data() as ExamAttempt), id: doc.id } : null;
  }
  if (mode === "local-file") return (await readLocal()).attempts.find((a) => a.id === id) || null;
  return null;
}

/** Creates the attempt only if it does not exist yet — starting twice returns the first one. */
export async function createAttemptOnce(attempt: ExamAttempt): Promise<ExamAttempt> {
  const mode = requireWritable();
  if (mode === "firestore") {
    const ref = adminDb().collection(EXAM_ATTEMPTS_COLLECTION).doc(attempt.id);
    return adminDb().runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      if (cur.exists) return { ...(cur.data() as ExamAttempt), id: cur.id };
      tx.create(ref, clean(attempt));
      return attempt;
    });
  }
  const data = await readLocal();
  const cur = data.attempts.find((a) => a.id === attempt.id);
  if (cur) return cur;
  await writeLocal({ ...data, attempts: [...data.attempts, clean(attempt)] });
  return attempt;
}

/**
 * Read → change → write in one transaction, so a late autosave can never undo a submit.
 * `fn` returns the new attempt, or null to leave it untouched.
 */
export async function mutateAttempt(id: string, fn: (cur: ExamAttempt) => ExamAttempt | null): Promise<ExamAttempt | null> {
  const mode = requireWritable();
  if (mode === "firestore") {
    const ref = adminDb().collection(EXAM_ATTEMPTS_COLLECTION).doc(id);
    return adminDb().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const cur = { ...(snap.data() as ExamAttempt), id: snap.id };
      const next = fn(cur);
      if (!next) return cur;
      tx.set(ref, clean(next));
      return next;
    });
  }
  const data = await readLocal();
  const cur = data.attempts.find((a) => a.id === id);
  if (!cur) return null;
  const next = fn(cur);
  if (!next) return cur;
  await writeLocal({ ...data, attempts: data.attempts.map((a) => (a.id === id ? clean(next) : a)) });
  return next;
}

/* ---------------- light reads for the home banner ---------------- */

export type SetSummary = Pick<ExamSet, "id" | "title" | "durationMin" | "openFrom" | "openUntil" | "assignAll" | "assignees" | "status">;
export type AttemptSummary = Pick<ExamAttempt, "id" | "setId" | "staffCode" | "deadlineAt" | "submittedAt">;

const SET_FIELDS = ["title", "durationMin", "openFrom", "openUntil", "assignAll", "assignees", "status"] as const;
const ATTEMPT_FIELDS = ["setId", "staffCode", "deadlineAt", "submittedAt"] as const;

const setSummary = (s: ExamSet): SetSummary => ({
  id: s.id,
  title: s.title,
  durationMin: s.durationMin,
  openFrom: s.openFrom,
  openUntil: s.openUntil,
  assignAll: s.assignAll,
  assignees: s.assignees,
  status: s.status
});

/** Open sets only, without the question snapshots. */
export async function fetchOpenSetSummaries(): Promise<SetSummary[]> {
  const mode = storageMode();
  if (mode === "firestore") {
    const snap = await adminDb().collection(EXAM_SETS_COLLECTION).where("status", "==", "open").select(...SET_FIELDS).get();
    return snap.docs.map((doc) => ({ ...(doc.data() as Omit<SetSummary, "id">), id: doc.id }));
  }
  if (mode === "local-file") return (await readLocal()).sets.filter((s) => s.status === "open").map(setSummary);
  return [];
}

export async function fetchSetSummaries(ids: string[]): Promise<SetSummary[]> {
  if (!ids.length) return [];
  const mode = storageMode();
  if (mode === "firestore") {
    const db = adminDb();
    const docs = await db.getAll(...ids.map((id) => db.collection(EXAM_SETS_COLLECTION).doc(id)), { fieldMask: [...SET_FIELDS] });
    return docs.filter((d) => d.exists).map((doc) => ({ ...(doc.data() as Omit<SetSummary, "id">), id: doc.id }));
  }
  if (mode === "local-file") return (await readLocal()).sets.filter((s) => ids.includes(s.id)).map(setSummary);
  return [];
}

/** This person's attempts, without answers or grades. */
export async function fetchAttemptSummaries(staffCode: string): Promise<AttemptSummary[]> {
  const mode = storageMode();
  if (mode === "firestore") {
    const snap = await adminDb().collection(EXAM_ATTEMPTS_COLLECTION).where("staffCode", "==", staffCode).select(...ATTEMPT_FIELDS).get();
    return snap.docs.map((doc) => ({ ...(doc.data() as Omit<AttemptSummary, "id">), id: doc.id }));
  }
  if (mode === "local-file") {
    return (await readLocal()).attempts
      .filter((a) => a.staffCode === staffCode)
      .map((a) => ({ id: a.id, setId: a.setId, staffCode: a.staffCode, deadlineAt: a.deadlineAt, submittedAt: a.submittedAt }));
  }
  return [];
}

// Claim in Firestore, then call the model outside the retryable transaction.
export async function gradeSubmission(set: ExamSet, attempt: ExamAttempt) {
  if (!attempt.instant || !attempt.submittedAt || attempt.gradingFinished) return attempt;
  const started = Date.now();
  let claimed = false;
  const row = await mutateAttempt(attempt.id, cur => {
    claimed = !cur.gradingFinished && started - (cur.gradingStarted || 0) > 35000;
    return claimed ? { ...cur, gradingStarted: started } : null;
  });
  if (!claimed || !row) return row ?? attempt;
  const ai = await gradeWritten(row.questions ?? set.questions, row.answers);
  return await mutateAttempt(row.id, cur => {
    if (cur.gradingStarted !== started) return null;
    const grades = { ...cur.grades };
    for (const [id, g] of Object.entries(ai)) {
      grades[id] = { ...g, ...grades[id] };
    }
    const next = { ...cur, grades, gradingFinished: true, gradeRev: (cur.gradeRev || 0) + 1 };
    return { ...next, gradedBy: cur.gradedBy || "AI", gradedAt: isGraded(set, next) ? new Date().toISOString() : null };
  }) ?? row;
}

export async function finishExpired(set: ExamSet, attempt: ExamAttempt, rules: ExamPassRules) {
  if (!attempt.instant || attempt.gradingFinished) return attempt;
  const row = attempt.submittedAt ? attempt : await mutateAttempt(attempt.id, cur => {
    if (cur.submittedAt || !isExpired(cur, Date.now())) return null;
    return { ...cur, submittedAt: cur.deadlineAt, submitMode: "expired",
      threshold: monthlyThreshold(Date.parse(cur.deadlineAt), rules.monthly) };
  });
  return row ? gradeSubmission(set, row) : attempt;
}

// Only new attempts opt in. Older documents have no gradingFinished field.
export async function unfinishedAttempts() {
  if (storageMode() !== "firestore") return (await readLocal()).attempts.filter(a => a.gradingFinished === false);
  const snap = await adminDb().collection(EXAM_ATTEMPTS_COLLECTION).where("gradingFinished", "==", false).get();
  return snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as ExamAttempt));
}
