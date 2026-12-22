import Link from "next/link";
import { redirect } from "next/navigation";
import { canWrite, requireUser } from "../../../../lib/auth.ts";
import { displayNameFor, employeeDirectory, employmentTypeFor } from "../../../../lib/employee-directory.ts";
import {
  asSkillTrack,
  evalPositionFor,
  mergeTouched,
  monthlyScore,
  sanitizeTouched,
  sanitizeAnswers,
  sanitizeSkillScores,
  type EvalPosition
} from "../../../../lib/staff-eval-criteria.ts";
import { fetchStaffEvals, saveStaffEvalMerged, staffEvalId, type StaffEvalRecord } from "../../../../lib/staff-eval-store.ts";
import { addSkillSession, deleteSkillSession, fetchSkillSessions } from "../../../../lib/skill-session-store.ts";
import { sanitizeSession, type SkillSession } from "../../../../lib/skill-sessions.ts";
import { StaffEvalForm, type ExamResultRow } from "../../../../components/StaffEvalForm.tsx";
import { history, bestAttempt, examResult } from "../../../../lib/exam-run.ts";
import { fetchPassRules, fetchAttempts, fetchSets } from "../../../../lib/exam-run-store.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { loadAutoSystem } from "../../../../lib/staff-eval-auto-server.ts";
import type { AutoSystemAnswers } from "../../../../lib/staff-eval-auto.ts";

// แบบประเมินพนักงาน ชั่วคราว / ประจำ (ร่าง 8 ธ.ค. 69) — เห็นเฉพาะแอดมิน.
// เกณฑ์ทั้งหมดอยู่ใน lib/staff-eval-criteria.ts · ไม่ผูก KPI / เงินเดือน.

type PageProps = { searchParams?: Promise<{ staff?: string }> };

export type SaveStaffEvalResult = { ok: true; record: StaffEvalRecord } | { ok: false; error: string };

async function saveStaffEvalAction(payload: string): Promise<SaveStaffEvalResult> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const staffCode = typeof raw.staffCode === "string" ? raw.staffCode : "";
  const round = typeof raw.round === "string" ? raw.round : "";
  const position: EvalPosition = raw.position === "ft" ? "ft" : "pt";
  if (!employeeDirectory.some((e) => e.code === staffCode)) return { ok: false, error: "ไม่พบพนักงาน" };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(round)) return { ok: false, error: "รอบประเมินไม่ถูกต้อง" };

  const answers = sanitizeAnswers(raw.answers, position);
  const notesSrc = (raw.notes && typeof raw.notes === "object" ? raw.notes : {}) as Record<string, unknown>;
  const notes: Record<string, string> = {};
  for (const [k, v] of Object.entries(notesSrc)) if (typeof v === "string" && v.trim()) notes[k.slice(0, 40)] = v.slice(0, 1000);

  const incoming: StaffEvalRecord = {
    id: staffEvalId(staffCode, round),
    staffCode,
    round,
    position,
    skillTrack: asSkillTrack(raw.skillTrack),
    answers,
    skills: sanitizeSkillScores(raw.skills),
    notes,
    monthlyTotal: monthlyScore(position, answers).total,
    by: user.actualName || user.actualEmail,
    updatedAt: new Date().toISOString(),
    // สกิลในใบนี้คิดจากรายการสอบแยก (สำเนา ณ ตอนบันทึก) — ไม่ใช่ที่กดในใบแบบเก่า
    ...(raw.skillsFrom === "sessions" ? { skillsFrom: "sessions" as const } : {})
  };
  // แชมป์กับเนมคุมคนละฐานแล้วบันทึกคนเดียวกันได้: ทับเฉพาะส่วนที่เครื่องนี้แก้ (ใบจากหน้าเก่าที่ไม่ส่ง touched = ทับทั้งใบแบบเดิม)
  const touched = sanitizeTouched(raw.touched);
  let record: StaffEvalRecord;
  try {
    record = await saveStaffEvalMerged(incoming.id, (existing) => {
      if (!existing || !touched) return incoming;
      const merged = mergeTouched(existing, incoming, touched);
      if (incoming.skillsFrom === "sessions") Object.assign(merged, { skills: incoming.skills, skillsFrom: "sessions" });
      return { ...merged, monthlyTotal: monthlyScore(merged.position, merged.answers).total };
    });
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
  return { ok: true, record };
}

async function loadHistoryAction(staffCode: string): Promise<StaffEvalRecord[]> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return [];
  if (!employeeDirectory.some((e) => e.code === staffCode)) return [];
  return fetchStaffEvals(staffCode).catch(() => []);
}

export type SessionResult = { ok: true; session: SkillSession } | { ok: false; error: string };

async function saveSessionAction(staffCode: string, payload: string): Promise<SessionResult> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  if (!employeeDirectory.some((e) => e.code === staffCode)) return { ok: false, error: "ไม่พบพนักงาน" };
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const input = sanitizeSession(raw);
  if (!input) return { ok: false, error: "กดระดับอย่างน้อย 1 ข้อ และตรวจวันเวลาที่สอบ" };
  try {
    const session = await addSkillSession({ ...input, staffCode, by: user.actualName || user.actualEmail });
    return { ok: true, session };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function deleteSessionAction(staffCode: string, id: string): Promise<{ ok: boolean }> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin" || !canWrite(user) || typeof id !== "string") return { ok: false };
  return { ok: await deleteSkillSession(id, staffCode).catch(() => false) };
}

async function loadSessionsAction(staffCode: string): Promise<SkillSession[]> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return [];
  if (!employeeDirectory.some((e) => e.code === staffCode)) return [];
  return fetchSkillSessions(staffCode).catch(() => []);
}

async function loadAutoAction(staffCode: string, round: string): Promise<AutoSystemAnswers | null> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return null;
  if (!employeeDirectory.some((e) => e.code === staffCode)) return null;
  return loadAutoSystem(staffCode, round);
}

export default async function StaffEvalPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const params = searchParams ? await searchParams : {};

  // ใบชั่วคราว / ประจำ ตามตำแหน่งที่ตั้งไว้ในหน้าจัดการพนักงาน (ตรงกับ KPI รายเดือน)
  const positionByCode = new Map((await listStaff().catch(() => [])).map((p) => [p.code, p.position]));
  const staff = employeeDirectory.map((e) => ({
    code: e.code,
    name: displayNameFor(e.code),
    position: evalPositionFor(positionByCode.get(e.code), employmentTypeFor(e.code))
  }));
  const initialStaff = params.staff && staff.some((s) => s.code === params.staff) ? params.staff : "";
  const initialHistory = initialStaff ? await fetchStaffEvals(initialStaff).catch(() => []) : [];
  const initialSessions = initialStaff ? await fetchSkillSessions(initialStaff).catch(() => []) : [];

  // ผลสอบข้อเขียนออนไลน์ — แสดงอย่างเดียว ไม่เข้าคะแนนประเมิน / KPI / เงินเดือน
  const [rules, examSets, examAttempts] = await Promise.all([fetchPassRules(), fetchSets().catch(() => []), fetchAttempts().catch(() => [])]);
  const setById = new Map(examSets.map((s) => [s.id, s]));
  const examResults: Record<string, ExamResultRow[]> = {};
  const now = Date.now();
  const seen = new Set<string>();
  for (const row of examAttempts) {
    const set = setById.get(row.setId);
    const key = JSON.stringify([row.staffCode, row.setId]);
    if (!set || seen.has(key)) continue;
    seen.add(key);
    const a = bestAttempt(set, history(examAttempts, set.id, row.staffCode), now);
    if (!a) continue;
    (examResults[a.staffCode] ||= []).push({
      setId: set.id,
      title: set.title,
      date: a.submittedAt || a.deadlineAt,
      result: examResult(set, a, rules),
      href: `/admin/exam-sets/${set.id}?staff=${encodeURIComponent(a.staffCode)}`
    });
  }
  for (const rows of Object.values(examResults)) rows.sort((x, y) => y.date.localeCompare(x.date));

  return (
    <main className="page staff-eval">
      <Link href="/" className="back-link">← กลับ Dashboard</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">แบบประเมินพนักงาน · ร่าง 8 ธ.ค. 69</p>
          <h2>ประเมิน ชั่วคราว และ ประจำ</h2>
          <p>
            สองใบ: <b>ผลงานเดือนนี้</b> เต็ม 100 จากตัวเลขที่ระบบนับให้เองกับการสุ่มดูหน้าร้าน และ <b>สกิลติดตัว</b> ให้คะแนนทีละข้อย่อยตาม matrix
            ระดับที่ได้เก็บไว้กับน้องทุกรอบ ทุกข้อนับได้หรือติ๊กได้ · ยังไม่ผูก KPI และเงินเดือน
          </p>
        </div>
      </section>
      <StaffEvalForm
        staff={staff}
        initialStaff={initialStaff}
        initialHistory={initialHistory}
        canSave={canWrite(user)}
        save={saveStaffEvalAction}
        loadHistory={loadHistoryAction}
        initialSessions={initialSessions}
        saveSession={saveSessionAction}
        deleteSession={deleteSessionAction}
        loadSessions={loadSessionsAction}
        loadAuto={loadAutoAction}
        examResults={examResults}
      />
    </main>
  );
}
