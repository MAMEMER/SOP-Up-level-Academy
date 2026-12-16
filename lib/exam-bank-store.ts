import "server-only";
import { reviewedSource } from "./exam-import-source.ts";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { planImport } from "./exam-import.ts";
import { planFileImport, type FileImportResult } from "./exam-file-import.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import type { ExamQuestion, SeedQuestion } from "./exam-bank.ts";

// คลังข้อสอบ (/admin/exam-bank). เขียนด้วย service account เหมือน staff-eval-store — 1 doc ต่อข้อ.
// ไม่ผูก KPI / เงินเดือน.

export const EXAM_BANK_COLLECTION = "sop_exam_bank";

const LOCAL_STORE = join(process.cwd(), ".data", "exam-bank.json");
const runningOnVercel = Boolean(process.env.VERCEL);

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

async function readLocal(): Promise<ExamQuestion[]> {
  try {
    return (JSON.parse(await readFile(LOCAL_STORE, "utf8")) as { questions?: ExamQuestion[] }).questions || [];
  } catch {
    return [];
  }
}

async function writeLocal(rows: ExamQuestion[]) {
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ questions: rows }, null, 2), "utf8");
}

export async function fetchQuestions(): Promise<ExamQuestion[]> {
  const mode = storageMode();
  let rows: ExamQuestion[] = [];
  if (mode === "firestore") {
    const snap = await adminDb().collection(EXAM_BANK_COLLECTION).get();
    rows = snap.docs.map((doc) => ({ ...(doc.data() as ExamQuestion), id: doc.id }));
  } else if (mode === "local-file") {
    rows = await readLocal();
  }
  return rows.sort((a, b) => (a.seq || 0) - (b.seq || 0));
}

export async function fetchQuestion(id: string): Promise<ExamQuestion | null> {
  const mode = storageMode();
  if (mode === "firestore") {
    const doc = await adminDb().collection(EXAM_BANK_COLLECTION).doc(id).get();
    return doc.exists ? { ...(doc.data() as ExamQuestion), id: doc.id } : null;
  }
  if (mode === "local-file") return (await readLocal()).find((q) => q.id === id) || null;
  return null;
}

export async function saveQuestion(q: ExamQuestion, expected?: string): Promise<void> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("exam_bank_storage_unavailable");
  const clean = JSON.parse(JSON.stringify(q)) as ExamQuestion; // Firestore rejects undefined
  if (mode === "firestore") {
    const ref = adminDb().collection(EXAM_BANK_COLLECTION).doc(q.id);
    if (expected === undefined) await ref.set(clean);
    else await adminDb().runTransaction(async tx => {
      if ((await tx.get(ref)).data()?.updatedAt !== expected) throw Error("stale question");
      tx.set(ref, clean);
    });
    return;
  }
  const rows = await readLocal();
  if (expected !== undefined && rows.find(row => row.id === q.id)?.updatedAt !== expected) throw Error("stale question");
  await writeLocal([...rows.filter((r) => r.id !== q.id), clean]);
}

/** Writes the first set of questions. Skips ids that already exist, so pressing twice never overwrites edits. */
export async function importSeed(by: string): Promise<number> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("exam_bank_storage_unavailable");
  // ข้อสอบชุดแรก 257 ข้อ (ไฟล์ข้อสอบ 200 + การใช้ระบบ 32 + กติกาเกมพื้นฐาน 25, 10 ธ.ค. 69) — โหลดตอนกดนำเข้าเท่านั้น
  const examBankSeed = (await import("./exam-bank-seed.json")).default as SeedQuestion[];
  const existing = new Set((await fetchQuestions()).map((q) => q.id));
  const now = new Date().toISOString();
  const fresh: ExamQuestion[] = examBankSeed
    .filter((s) => !existing.has(s.id))
    .map((s) => ({ ...s, status: "use", by, updatedAt: now }));
  if (!fresh.length) return 0;
  if (mode === "firestore") {
    const db = adminDb();
    for (let i = 0; i < fresh.length; i += 400) {
      const batch = db.batch();
      for (const q of fresh.slice(i, i + 400)) batch.set(db.collection(EXAM_BANK_COLLECTION).doc(q.id), q);
      await batch.commit();
    }
  } else {
    await writeLocal([...(await readLocal()), ...fresh]);
  }
  return fresh.length;
}

// Only the server loads the reviewed answers. Bind confirmation to the previewed bank.
export async function importReviewed(by: string, confirmation?: string) {
  const mode = storageMode();
  if (mode === "unavailable") throw Error("exam_bank_storage_unavailable");
  const data = await reviewedSource();
  const db = mode === "firestore" ? adminDb() : null;
  const docs = db ? (await db.collection(EXAM_BANK_COLLECTION).get()).docs : [];
  const versions = new Map(docs.map(doc => [doc.id, doc.updateTime]));
  const rows = db ? docs.map(doc => ({ ...doc.data() as ExamQuestion, id: doc.id })) : await readLocal();
  const { writes, summary } = planImport(rows, data, by, new Date().toISOString());
  const token = createHash("sha256").update(JSON.stringify([by, data.version, summary, db ? [...versions] : rows])).digest("hex");
  if (confirmation === undefined) return { summary, token };
  if (confirmation !== token) return { error: "คลังเปลี่ยนแล้ว กรุณาตรวจยอดอีกครั้ง" };
  if (db) {
    for (let i = 0; i < writes.length; i += 399) {
      const chunk = writes.slice(i, i + 399);
      const batch = db.batch();
      for (const q of chunk) {
        const ref = db.collection(EXAM_BANK_COLLECTION).doc(q.id);
        const lastUpdateTime = versions.get(q.id);
        if (lastUpdateTime) batch.update(ref, { ...q }, { lastUpdateTime });
        else batch.create(ref, q);
      }
      batch.create(db.collection("admin_logs").doc(), {
        admin: by, action: "exam_bank_import", source: "sop", timestamp: FieldValue.serverTimestamp(),
        details: "นำเข้าคลังข้อสอบ " + data.version, meta: { ids: chunk.map(q => q.id) }
      });
      await batch.commit();
    }
  } else if (writes.length) {
    const merged = new Map(rows.map(q => [q.id, q]));
    for (const q of writes) merged.set(q.id, q);
    await writeLocal([...merged.values()]);
  }
  return { summary, token: null };
}

/** Generic owner-reviewed JSON import. No confirmation = dry run (summary + token). The token binds the confirm
 *  to the same file, the same person and the same bank state; anything changed in between → preview again. */
export async function importFile(by: string, raw: string, confirmation?: string): Promise<FileImportResult> {
  const mode = storageMode();
  if (mode === "unavailable") throw Error("exam_bank_storage_unavailable");
  const db = mode === "firestore" ? adminDb() : null;
  const docs = db ? (await db.collection(EXAM_BANK_COLLECTION).get()).docs : [];
  const versions = new Map(docs.map(doc => [doc.id, doc.updateTime]));
  const rows = db ? docs.map(doc => ({ ...doc.data() as ExamQuestion, id: doc.id })) : await readLocal();
  const plan = planFileImport(rows, raw, by, new Date().toISOString());
  if ("error" in plan) return { error: plan.error ?? "ไฟล์ไม่ถูกต้อง" };
  const { writes, summary } = plan;
  // updatedAt is part of the plan; leave it out of the token so the preview and the confirm agree
  const fileHash = createHash("sha256").update(raw).digest("hex");
  const token = createHash("sha256").update(JSON.stringify([by, fileHash, summary, db ? [...versions].map(([id, t]) => [id, t.toMillis()]) : rows])).digest("hex");
  if (confirmation === undefined) return { summary, token };
  if (confirmation !== token) return { error: "คลังหรือไฟล์เปลี่ยนแล้ว กรุณาตรวจยอดอีกครั้ง" };
  if (db) {
    for (let i = 0; i < writes.length; i += 399) {
      const chunk = writes.slice(i, i + 399);
      const batch = db.batch();
      for (const q of chunk) {
        const ref = db.collection(EXAM_BANK_COLLECTION).doc(q.id);
        const clean = JSON.parse(JSON.stringify(q)) as ExamQuestion; // Firestore rejects undefined
        const lastUpdateTime = versions.get(q.id);
        if (lastUpdateTime) {
          // update (not set) keeps the lastUpdateTime guard; fields the import cleared are deleted explicitly
          const old = rows.find(r => r.id === q.id) ?? {};
          const gone = Object.fromEntries(Object.keys(old).filter(k => k !== "id" && !(k in clean)).map(k => [k, FieldValue.delete()]));
          batch.update(ref, { ...gone, ...clean }, { lastUpdateTime });
        } else batch.create(ref, clean);
      }
      batch.create(db.collection("admin_logs").doc(), {
        admin: by, action: "exam_bank_file_import", source: "sop", timestamp: FieldValue.serverTimestamp(),
        details: "นำเข้าไฟล์ข้อสอบ " + summary.version + (summary.note ? " · " + summary.note : ""), meta: { ids: chunk.map(q => q.id) }
      });
      await batch.commit();
    }
  } else if (writes.length) {
    const merged = new Map(rows.map(q => [q.id, q]));
    for (const q of writes) merged.set(q.id, JSON.parse(JSON.stringify(q)) as ExamQuestion);
    await writeLocal([...merged.values()]);
  }
  return { summary, token: null };
}
