import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { canWrite, requireUser } from "../../../../lib/auth.ts";
import { displayNameFor, employeeDirectory } from "../../../../lib/employee-directory.ts";
import { fetchQuestions } from "../../../../lib/exam-bank-store.ts";
import {
  ATTEMPT_STATE_LABEL,
  attemptId,
  attemptState,
  newSetId,
  parsePassRules,
  sanitizeSetInput,
  snapshotQuestion,
  type AttemptState,
  type ExamSet
} from "../../../../lib/exam-run.ts";
import { ExamRulesPanel } from "../../../../components/ExamRulesPanel.tsx";
import { fetchPassRules, savePassRules, fetchAttempts, fetchSet, fetchSets, saveSet } from "../../../../lib/exam-run-store.ts";
import { ExamSetBuilder } from "../../../../components/ExamSetBuilder.tsx";

// ชุดข้อสอบออนไลน์ — แอดมินสุ่มข้อจากคลัง (เฉพาะข้อที่ใช้) แล้วส่งให้พนักงานทำบน /exam.
// บันทึกเป็นสำเนา: แก้คลังทีหลังไม่กระทบชุดที่สร้างแล้ว. ไม่ผูก KPI / เงินเดือน.

export const dynamic = "force-dynamic";

export type CreateSetResult = { ok: true; id: string } | { ok: false; error: string };

type Editor = { ok: true; by: string } | { ok: false; error: string };

async function editor(): Promise<Editor> {
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  return { ok: true, by: user.actualName || user.actualEmail || "แอดมิน" };
}

async function saveRulesAction(input: unknown): Promise<string> {
  "use server";
  const who = await editor();
  if (!who.ok) return who.error;
  const rules = parsePassRules(input);
  if (!rules) return "กรอกเกณฑ์ทุกหมวดตั้งแต่ 0 ถึง 100";
  try {
    await savePassRules(rules);
    revalidatePath("/admin/exam-sets");
    return "";
  } catch {
    return "บันทึกไม่ได้ ลองอีกครั้ง";
  }
}

async function createSetAction(payload: string): Promise<CreateSetResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const res = sanitizeSetInput(raw, employeeDirectory.map((e) => e.code));
  if (!res.ok) return res;
  try {
    const bank = new Map((await fetchQuestions()).map((q) => [q.id, q]));
    const picked = res.input.questionIds.map((id) => bank.get(id)).filter((q) => q && (q.status || "use") === "use");
    if (picked.length !== res.input.questionIds.length) return { ok: false, error: "มีบางข้อถูกแก้เป็นไม่เอาหรือถูกลบ สุ่มใหม่หรือเอาข้อนั้นออก" };
    const now = new Date().toISOString();
    const set: ExamSet = {
      id: newSetId(),
      title: res.input.title,
      durationMin: res.input.durationMin,
      openFrom: res.input.openFrom,
      openUntil: res.input.openUntil,
      assignAll: res.input.assignAll,
      assignees: res.input.assignees,
      questions: picked.map((q) => snapshotQuestion(q!)),
      status: "open",
      released: false,
      createdBy: who.by,
      createdAt: now,
      updatedAt: now
    };
    await saveSet(set);
    revalidatePath("/admin/exam-sets");
    revalidatePath("/exam");
    return { ok: true, id: set.id };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function toggleOpenAction(formData: FormData) {
  "use server";
  const who = await editor();
  if (!who.ok) return;
  const set = await fetchSet(String(formData.get("id") || ""));
  if (!set) return;
  await saveSet({ ...set, status: set.status === "open" ? "closed" : "open", updatedAt: new Date().toISOString() });
  revalidatePath("/admin/exam-sets");
  revalidatePath(`/admin/exam-sets/${set.id}`);
  revalidatePath("/exam");
  revalidatePath("/");
}

function thaiDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(d);
}

const STATE_TONE: Record<AttemptState, string> = { not_started: "", in_progress: " staff-eval__st--low", submitted: " exam-sets__st--wait", graded: " staff-eval__st--ok" };

export default async function ExamSetsPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const [sets, attempts, bank, rules] = await Promise.all([
    fetchSets().catch(() => []),
    fetchAttempts().catch(() => []),
    fetchQuestions().catch(() => []),
    fetchPassRules()
  ]);
  const byId = new Map(attempts.map((a) => [a.id, a]));
  const staff = employeeDirectory.map((e) => ({ code: e.code, name: displayNameFor(e.code) }));
  const now = Date.now();
  const writable = canWrite(user);

  return (
    <main className="page staff-eval exam-bank exam-sets">
      <Link href="/admin/exam-bank" className="back-link">← คลังข้อสอบ</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ข้อสอบออนไลน์</p>
          <h2>ชุดข้อสอบ</h2>
          <p>สุ่มข้อจากคลัง (เฉพาะข้อที่ใช้) เลือกคนสอบ แล้วพนักงานทำบนมือถือที่หน้า &quot;ข้อสอบออนไลน์&quot; · ไม่ผูก KPI และเงินเดือน</p>
        </div>
      </section>

      {writable ? <ExamRulesPanel initial={rules} save={saveRulesAction} /> : null}
      <ExamSetBuilder bank={bank} staff={staff} canSave={writable} create={createSetAction} />

      <section className="staff-eval__sec">
        <p className="eyebrow">ชุดที่สร้างแล้ว</p>
        {sets.length === 0 ? <div className="staff-eval__card"><p className="staff-eval__muted">ยังไม่มีชุดข้อสอบ</p></div> : null}
        {sets.map((s) => {
          const people = s.assignAll ? staff : staff.filter((p) => s.assignees.includes(p.code));
          const rows = people.map((p) => ({ ...p, state: attemptState(s, byId.get(attemptId(s.id, p.code)) || null, now) }));
          const count = (st: AttemptState) => rows.filter((r) => r.state === st).length;
          return (
            <div key={s.id} className="staff-eval__card">
              <div className="exam-sets__head">
                <div className="exam-sets__head-text">
                  <b className="exam-sets__title">{s.title}</b>
                  <span className="staff-eval__muted">
                    {s.questions.length} ข้อ · {s.durationMin} นาที · {thaiDateTime(s.openFrom)} – {thaiDateTime(s.openUntil)}
                  </span>
                </div>
                <span className={`staff-eval__st${s.status === "open" ? " staff-eval__st--ok" : ""}`}>{s.status === "open" ? "เปิดอยู่" : "ปิดแล้ว"}</span>
              </div>
              <div className="exam-bank__stats">
                {(Object.keys(ATTEMPT_STATE_LABEL) as AttemptState[]).map((st) => <span key={st}>{ATTEMPT_STATE_LABEL[st]} {count(st)}</span>)}
                {s.released ? <span>ประกาศผลแล้ว</span> : null}
              </div>
              <ul className="exam-sets__people">
                {rows.map((r) => (
                  <li key={r.code}>
                    <Link href={`/admin/exam-sets/${s.id}?staff=${encodeURIComponent(r.code)}`}>
                      <span className="exam-sets__name">{r.name}</span>
                      <span className={`staff-eval__st${STATE_TONE[r.state]}`}>{ATTEMPT_STATE_LABEL[r.state]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="staff-eval__bar">
                <Link href={`/admin/exam-sets/${s.id}`} className="staff-eval__btn staff-eval__btn--primary exam-sets__link">ตรวจ / ดูรายละเอียด</Link>
                {writable ? (
                  <form action={toggleOpenAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <button type="submit" className="staff-eval__btn">{s.status === "open" ? "ปิดชุดนี้" : "เปิดอีกครั้ง"}</button>
                  </form>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}
