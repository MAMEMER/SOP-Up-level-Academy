import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import type { EvalAnswers, EvalPosition, SkillScores, SkillTrack } from "./staff-eval-criteria.ts";

// ผลแบบประเมิน ชั่วคราว / ประจำ (/admin/staff-eval). เขียนด้วย service account
// เหมือน skill-review-store — ไม่ผูก KPI / เงินเดือน. 1 doc ต่อคนต่อรอบ: `${staffCode}__${round}`.

export const STAFF_EVALS_COLLECTION = "sop_staff_evals";

export type StaffEvalRecord = {
  id: string;
  staffCode: string;
  /** YYYY-MM */
  round: string;
  position: EvalPosition;
  /** ชุดสกิลที่สอบ — ไม่มีในผลเก่า = ชุดเต็ม */
  skillTrack?: SkillTrack;
  /** "sessions" = skills เป็นสำเนาโปรไฟล์จากรายการสอบแยก ณ ตอนบันทึก · ไม่มี = กดในใบแบบเก่า (ใช้เป็นฐาน) */
  skillsFrom?: "sessions";
  answers: EvalAnswers;
  /** สกิลติดตัว ณ รอบนี้ (รวมคะแนนที่ยกมาจากรอบก่อน) */
  skills: SkillScores;
  notes: Record<string, string>;
  monthlyTotal: number | null;
  by: string;
  updatedAt: string;
};

const LOCAL_STORE = join(process.cwd(), ".data", "staff-evals.json");
const runningOnVercel = Boolean(process.env.VERCEL);

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

async function readLocal(): Promise<StaffEvalRecord[]> {
  try {
    return (JSON.parse(await readFile(LOCAL_STORE, "utf8")) as { evals?: StaffEvalRecord[] }).evals || [];
  } catch {
    return [];
  }
}

export function staffEvalId(staffCode: string, round: string) {
  return `${staffCode}__${round}`;
}

export async function fetchStaffEvals(staffCode: string): Promise<StaffEvalRecord[]> {
  const mode = storageMode();
  let rows: StaffEvalRecord[] = [];
  if (mode === "firestore") {
    const snap = await adminDb().collection(STAFF_EVALS_COLLECTION).where("staffCode", "==", staffCode).get();
    rows = snap.docs.map((doc) => doc.data() as StaffEvalRecord);
  } else if (mode === "local-file") {
    rows = (await readLocal()).filter((r) => r.staffCode === staffCode);
  }
  return rows.sort((a, b) => a.round.localeCompare(b.round));
}

export async function saveStaffEval(record: StaffEvalRecord): Promise<void> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("staff_eval_storage_unavailable");
  if (mode === "firestore") {
    await adminDb().collection(STAFF_EVALS_COLLECTION).doc(record.id).set(record);
    return;
  }
  const rows = await readLocal();
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ evals: [...rows.filter((r) => r.id !== record.id), record] }, null, 2), "utf8");
}

/** บันทึกแบบรวมกับของที่อยู่ในระบบตอนนี้ (อ่าน-เขียนใน transaction) — build ได้ของเดิม (หรือ null) แล้วคืนใบที่จะเก็บ */
export async function saveStaffEvalMerged(id: string, build: (existing: StaffEvalRecord | null) => StaffEvalRecord): Promise<StaffEvalRecord> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("staff_eval_storage_unavailable");
  if (mode === "firestore") {
    const db = adminDb();
    const ref = db.collection(STAFF_EVALS_COLLECTION).doc(id);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const record = build(snap.exists ? (snap.data() as StaffEvalRecord) : null);
      tx.set(ref, record);
      return record;
    });
  }
  const rows = await readLocal();
  const record = build(rows.find((r) => r.id === id) || null);
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify({ evals: [...rows.filter((r) => r.id !== id), record] }, null, 2), "utf8");
  return record;
}
