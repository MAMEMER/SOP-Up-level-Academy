import Link from "next/link";
import { redirect } from "next/navigation";
import { canWrite, requireUser } from "../../../../lib/auth.ts";
import { displayNameFor, employeeDirectory, employmentTypeFor } from "../../../../lib/employee-directory.ts";
import {
  monthlyScore,
  sanitizeAnswers,
  sanitizeSkillScores,
  type EvalPosition
} from "../../../../lib/staff-eval-criteria.ts";
import { fetchStaffEvals, saveStaffEval, staffEvalId, type StaffEvalRecord } from "../../../../lib/staff-eval-store.ts";
import { StaffEvalForm } from "../../../../components/StaffEvalForm.tsx";

// แบบประเมินพนักงาน Part-time / Full-time (ร่าง 8 ธ.ค. 69) — เห็นเฉพาะแอดมิน.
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

  const record: StaffEvalRecord = {
    id: staffEvalId(staffCode, round),
    staffCode,
    round,
    position,
    answers,
    skills: sanitizeSkillScores(raw.skills),
    notes,
    monthlyTotal: monthlyScore(position, answers).total,
    by: user.actualName || user.actualEmail,
    updatedAt: new Date().toISOString()
  };
  try {
    await saveStaffEval(record);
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

export default async function StaffEvalPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const params = searchParams ? await searchParams : {};

  const staff = employeeDirectory.map((e) => ({
    code: e.code,
    name: displayNameFor(e.code),
    position: (employmentTypeFor(e.code) === "full_time" ? "ft" : "pt") as EvalPosition
  }));
  const initialStaff = params.staff && staff.some((s) => s.code === params.staff) ? params.staff : "";
  const initialHistory = initialStaff ? await fetchStaffEvals(initialStaff).catch(() => []) : [];

  return (
    <main className="page staff-eval">
      <Link href="/" className="back-link">← กลับ Dashboard</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">แบบประเมินพนักงาน · ร่าง 8 ธ.ค. 69</p>
          <h2>ประเมิน Part-time และ Full-time</h2>
          <p>
            สองใบ: <b>ผลงานเดือนนี้</b> เต็ม 100 จากตัวเลขในระบบกับการสุ่มดูหน้าร้าน และ <b>สกิลติดตัว</b> ให้คะแนนทีละข้อย่อยตาม matrix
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
      />
    </main>
  );
}
