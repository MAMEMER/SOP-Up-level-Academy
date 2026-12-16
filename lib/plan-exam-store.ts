import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { PLAN_ANSWERS_COLLECTION, type PlanAnswerRecord } from "./plan-exam.ts";

// คำตอบโจทย์วางแผนสินค้าที่บันทึกไว้ (/admin/plan-exam) — 1 doc ต่อการสอบ 1 ครั้ง กดบันทึกซ้ำ = อัปเดต doc เดิม
const LOCAL_STORE = join(process.cwd(), ".data", "plan-exam-answers.json");
const runningOnVercel = Boolean(process.env.VERCEL);

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

/** เลยกำหนดส่งแล้ว (ผ่อน 2 นาทีเผื่อกดส่งตรงเวลาพอดี) */
export const isLate = (rec: Pick<PlanAnswerRecord, "dueAt">, now = Date.now()) => Boolean(rec.dueAt) && now > Date.parse(rec.dueAt as string) + 2 * 60 * 1000;

async function readLocal(): Promise<PlanAnswerRecord[]> {
  try {
    return (JSON.parse(await readFile(LOCAL_STORE, "utf8")) as { rows?: PlanAnswerRecord[] }).rows || [];
  } catch {
    return [];
  }
}

export async function listPlanAnswers(limit = 40): Promise<PlanAnswerRecord[]> {
  const mode = storageMode();
  if (mode === "firestore") {
    const snap = await adminDb().collection(PLAN_ANSWERS_COLLECTION).orderBy("savedAt", "desc").limit(limit).get();
    return snap.docs.map((d) => d.data() as PlanAnswerRecord);
  }
  if (mode === "local-file") return (await readLocal()).sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(0, limit);
  return [];
}

export async function getPlanAnswer(id: string): Promise<PlanAnswerRecord | null> {
  if (!/^[\w-]{1,60}$/.test(id)) return null;
  const mode = storageMode();
  if (mode === "firestore") {
    const snap = await adminDb().collection(PLAN_ANSWERS_COLLECTION).doc(id).get();
    return snap.exists ? (snap.data() as PlanAnswerRecord) : null;
  }
  if (mode === "local-file") return (await readLocal()).find((r) => r.id === id) || null;
  return null;
}

/** id ว่าง = สร้างใหม่ · มี id = บันทึกทับครั้งเดิม (คงวันที่สร้างไว้) */
export async function savePlanAnswer(input: Omit<PlanAnswerRecord, "id" | "createdAt" | "savedAt">, id?: string): Promise<PlanAnswerRecord> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("plan_answers_storage_unavailable");
  const now = new Date().toISOString();
  const prev = id ? await getPlanAnswer(id) : null;
  const record: PlanAnswerRecord = {
    ...input,
    id: prev?.id || randomUUID(),
    createdAt: prev?.createdAt || now,
    savedAt: now,
    // มอบให้น้องทำ → คงสถานะเดิมไว้เวลาแอดมินแก้/บันทึกทับ
    ...(input.status ? { status: input.status } : prev?.status ? { status: prev.status } : {}),
    ...(input.dueAt ? { dueAt: input.dueAt } : prev?.dueAt ? { dueAt: prev.dueAt } : {}),
    ...(prev?.submittedAt ? { submittedAt: prev.submittedAt } : {})
  };
  if (mode === "firestore") {
    await adminDb().collection(PLAN_ANSWERS_COLLECTION).doc(record.id).set(record);
  } else {
    const rows = await readLocal();
    await mkdir(dirname(LOCAL_STORE), { recursive: true });
    await writeFile(LOCAL_STORE, JSON.stringify({ rows: [...rows.filter((r) => r.id !== record.id), record] }, null, 2), "utf8");
  }
  return record;
}

/** โจทย์ที่มอบให้พนักงานคนนี้ (ใหม่สุดก่อน) */
export async function listPlanAnswersFor(staffCode: string): Promise<PlanAnswerRecord[]> {
  const mode = storageMode();
  let rows: PlanAnswerRecord[] = [];
  if (mode === "firestore") {
    const snap = await adminDb().collection(PLAN_ANSWERS_COLLECTION).where("staffCode", "==", staffCode).get();
    rows = snap.docs.map((d) => d.data() as PlanAnswerRecord);
  } else if (mode === "local-file") {
    rows = (await readLocal()).filter((r) => r.staffCode === staffCode);
  }
  return rows.filter((r) => r.status).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** น้องบันทึก/ส่งคำตอบของตัวเอง — ได้เฉพาะโจทย์ของตัวเองที่ยังไม่ส่ง */
export async function staffSavePlanAnswers(
  id: string,
  staffCode: string,
  build: (rec: PlanAnswerRecord) => Pick<PlanAnswerRecord, "answers"> & { submit: boolean; stockAtSubmit?: Record<string, number | null> }
): Promise<PlanAnswerRecord | "not-found" | "locked" | "late"> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("plan_answers_storage_unavailable");
  const apply = (rec: PlanAnswerRecord): PlanAnswerRecord => {
    const next = build(rec);
    const now = new Date().toISOString();
    return { ...rec, answers: next.answers, savedAt: now, ...(next.submit ? { status: "submitted" as const, submittedAt: now, ...(next.stockAtSubmit ? { stockAtSubmit: next.stockAtSubmit } : {}) } : {}) };
  };
  if (mode === "firestore") {
    const db = adminDb();
    const ref = db.collection(PLAN_ANSWERS_COLLECTION).doc(id);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const rec = snap.exists ? (snap.data() as PlanAnswerRecord) : null;
      if (!rec || rec.staffCode !== staffCode) return "not-found" as const;
      if (rec.status !== "assigned") return "locked" as const;
      if (isLate(rec)) return "late" as const;
      const next = apply(rec);
      tx.set(ref, next);
      return next;
    });
  }
  const rows = await readLocal();
  const rec = rows.find((r) => r.id === id);
  if (!rec || rec.staffCode !== staffCode) return "not-found";
  if (rec.status !== "assigned") return "locked";
  if (isLate(rec)) return "late";
  const next = apply(rec);
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ rows: [...rows.filter((r) => r.id !== id), next] }, null, 2), "utf8");
  return next;
}

/** น้องเลือกสาขาที่สอบ → เก็บสาขา + โจทย์ (ทำได้ครั้งเดียว ตอนยังไม่เลือก) */
export async function staffStartPlan(id: string, staffCode: string, branch: string, exam: PlanAnswerRecord["exam"]): Promise<PlanAnswerRecord | "not-found" | "started" | "late"> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("plan_answers_storage_unavailable");
  const apply = (rec: PlanAnswerRecord): PlanAnswerRecord => ({ ...rec, branch, exam, savedAt: new Date().toISOString() });
  if (mode === "firestore") {
    const db = adminDb();
    const ref = db.collection(PLAN_ANSWERS_COLLECTION).doc(id);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const rec = snap.exists ? (snap.data() as PlanAnswerRecord) : null;
      if (!rec || rec.staffCode !== staffCode) return "not-found" as const;
      if (rec.branch || rec.status !== "assigned") return "started" as const;
      if (isLate(rec)) return "late" as const;
      const next = apply(rec);
      tx.set(ref, next);
      return next;
    });
  }
  const rows = await readLocal();
  const rec = rows.find((r) => r.id === id);
  if (!rec || rec.staffCode !== staffCode) return "not-found";
  if (rec.branch || rec.status !== "assigned") return "started";
  if (isLate(rec)) return "late";
  const next = apply(rec);
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ rows: [...rows.filter((r) => r.id !== id), next] }, null, 2), "utf8");
  return next;
}
