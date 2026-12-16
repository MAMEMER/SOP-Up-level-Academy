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
  const record: PlanAnswerRecord = { ...input, id: prev?.id || randomUUID(), createdAt: prev?.createdAt || now, savedAt: now };
  if (mode === "firestore") {
    await adminDb().collection(PLAN_ANSWERS_COLLECTION).doc(record.id).set(record);
  } else {
    const rows = await readLocal();
    await mkdir(dirname(LOCAL_STORE), { recursive: true });
    await writeFile(LOCAL_STORE, JSON.stringify({ rows: [...rows.filter((r) => r.id !== record.id), record] }, null, 2), "utf8");
  }
  return record;
}
