import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";

// บันทึกการประชุม — เจ้าของ/แอดมินบันทึกหัวข้อ วันที่ รายละเอียด แล้วพนักงานกดรับทราบทีละคน
// (เก็บด้วย email ของผู้ล็อกอิน เหมือน staff-records.ts) เพื่อให้ตามได้ว่าใครยังไม่อ่าน.
// เก็บแบบเดียวกับ kpi-v2-store.ts: Firestore บน Vercel, ไฟล์ JSON ตอน dev ในเครื่อง.

export const MEETING_NOTES_COLLECTION = "sop_meeting_notes";

export type MeetingNote = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /**
   * HH:mm เวลานัดหมายประชุม — ถ้ามีค่า ถือเป็น "การนัดหมาย" ที่ผูกกับคะแนน clock-in ด้วย
   * (ไม่ใช่แค่แจ้งเตือน): พนักงาน active ทุกคนต้อง clock-in ภายในเวลานี้ ต่อให้วันนั้นไม่มีตารางกะ
   * ไม่งั้นโดนหักคะแนนเหมือนมาสาย/ขาด clock-in — ดู lib/planner-kpi.ts (เนมขอ 2 ม.ค. 70).
   */
  meetingTime?: string;
  /**
   * emails ของพนักงานที่ถูกเลือกให้เข้านัดหมายนี้โดยเฉพาะ — ไม่ใส่ (undefined/ว่าง) = ทุกคน
   * active เหมือนเดิม. ใช้กรองแถบแจ้งเตือน/รายชื่อรับทราบ และคนที่ถูกตัดคะแนน clock-in (lib/planner-kpi.ts).
   */
  requiredStaffEmails?: string[];
  detail: string;
  createdBy: string;
  createdAt: string;
  /** emails ของพนักงานที่กดรับทราบแล้ว */
  acknowledgedBy: string[];
};

const LOCAL_STORE = join(process.cwd(), ".data", "meeting-notes.json");
const runningOnVercel = Boolean(process.env.VERCEL);

function storageMode(): "firestore" | "local-file" | "unavailable" {
  if (hasAdminCredentials()) return "firestore";
  return runningOnVercel ? "unavailable" : "local-file";
}

async function readLocal(): Promise<MeetingNote[]> {
  try {
    const parsed = JSON.parse(await readFile(LOCAL_STORE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocal(notes: MeetingNote[]) {
  await mkdir(dirname(LOCAL_STORE), { recursive: true });
  await writeFile(LOCAL_STORE, JSON.stringify(notes, null, 2), "utf8");
}

export async function fetchMeetingNotes(): Promise<MeetingNote[]> {
  const mode = storageMode();
  if (mode === "firestore") {
    const snap = await adminDb().collection(MEETING_NOTES_COLLECTION).orderBy("date", "desc").get();
    return snap.docs.map((doc) => doc.data() as MeetingNote);
  }
  if (mode === "local-file") {
    return (await readLocal()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }
  return [];
}

export async function fetchMeetingNote(id: string): Promise<MeetingNote | null> {
  const mode = storageMode();
  if (mode === "firestore") {
    const doc = await adminDb().collection(MEETING_NOTES_COLLECTION).doc(id).get();
    return doc.exists ? (doc.data() as MeetingNote) : null;
  }
  if (mode === "local-file") return (await readLocal()).find((note) => note.id === id) || null;
  return null;
}

export async function saveMeetingNote(note: MeetingNote): Promise<void> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("meeting_notes_storage_unavailable");
  if (mode === "firestore") {
    await adminDb().collection(MEETING_NOTES_COLLECTION).doc(note.id).set(note);
    return;
  }
  const notes = await readLocal();
  await writeLocal([...notes.filter((n) => n.id !== note.id), note]);
}

/** เพิ่มผู้รับทราบแบบ atomic (arrayUnion) — กดพร้อมกันหลายคนก็ไม่ทับกัน */
export async function acknowledgeMeetingNote(id: string, email: string): Promise<void> {
  const mode = storageMode();
  if (mode === "unavailable") throw new Error("meeting_notes_storage_unavailable");
  const clean = email.trim().toLowerCase();
  if (!id || !clean) return;
  if (mode === "firestore") {
    const ref = adminDb().collection(MEETING_NOTES_COLLECTION).doc(id);
    const doc = await ref.get();
    if (!doc.exists) return;
    await ref.update({ acknowledgedBy: FieldValue.arrayUnion(clean) });
    return;
  }
  const notes = await readLocal();
  const note = notes.find((n) => n.id === id);
  if (!note || note.acknowledgedBy.includes(clean)) return;
  note.acknowledgedBy = [...note.acknowledgedBy, clean];
  await writeLocal(notes);
}

export function newMeetingNoteId(): string {
  return `mn_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
