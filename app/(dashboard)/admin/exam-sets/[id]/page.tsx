import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { canWrite, requireUser } from "../../../../../lib/auth.ts";
import { displayNameFor, employeeDirectory } from "../../../../../lib/employee-directory.ts";
import {
  ATTEMPT_STATE_LABEL,
  history, bestAttempt, questionCount, forAttempt,
  attemptState,
  buildGradePrompt,
  isGraded,
  isSubmitted,
  mergeGrades,
  parseGradeReply,
  chainCorrect,
  writtenMax,
  sanitizeGradePatch,
  totals,
  type ExamAttempt,
  type SetQuestion
} from "../../../../../lib/exam-run.ts";
import { fetchPassRules, fetchAttempt, fetchAttempts, fetchSet, mutateAttempt, saveSet } from "../../../../../lib/exam-run-store.ts";
import { ExamGrader } from "../../../../../components/ExamGrader.tsx";

// ตรวจข้อสอบออนไลน์ — ปรนัยตรวจอัตโนมัติ, ข้ออธิบายแอดมินให้ 0–10 (AI เสนอได้ แต่แอดมินต้องกดยืนยันเอง).
// ไม่ผูก KPI / เงินเดือน.

export const dynamic = "force-dynamic";

export type GradeResult = { ok: true; attempt: ExamAttempt } | { ok: false; error: string };
export type AiGradeResult = { ok: true; score: number; reason: string } | { ok: false; error: string };

type Editor = { ok: true; by: string } | { ok: false; error: string };

async function editor(): Promise<Editor> {
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  return { ok: true, by: user.actualName || user.actualEmail || "แอดมิน" };
}

async function gradeAction(id: string, gradesJson: string): Promise<GradeResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  try {
    const attempt = await fetchAttempt(String(id));
    if (!attempt) return { ok: false, error: "ไม่พบการทำข้อสอบนี้" };
    const set = await fetchSet(attempt.setId);
    if (!set) return { ok: false, error: "ไม่พบชุดข้อสอบ" };
    if (!isSubmitted(attempt, Date.now())) return { ok: false, error: "ยังทำไม่เสร็จ รอส่งหรือหมดเวลาก่อน" };
    // only the essays this admin changed — grades another admin saved on other essays stay
    const patch = sanitizeGradePatch(JSON.parse(gradesJson), forAttempt(set, attempt), attempt.answers);
    if (!Object.keys(patch).length) return { ok: true, attempt };
    const now = new Date().toISOString();
    const next = await mutateAttempt(attempt.id, (cur) => {
      const merged = { ...cur, grades: mergeGrades(cur.grades, patch, who.by, now), gradedBy: who.by };
      return {
        ...merged,
        // หมดเวลาแต่ยังไม่มีเวลาส่ง → บันทึกให้ชัดว่าส่งตอนหมดเวลา
        submittedAt: cur.submittedAt || cur.deadlineAt,
        submitMode: cur.submitMode || "expired",
        gradedAt: isGraded(set, merged) ? now : null,
        gradeRev: (cur.gradeRev || 0) + 1
      };
    });
    if (!next) return { ok: false, error: "ไม่พบการทำข้อสอบนี้" };
    revalidatePath(`/admin/exam-sets/${set.id}`);
    revalidatePath("/admin/exam-sets");
    revalidatePath("/admin/staff-eval");
    revalidatePath("/exam");
    return { ok: true, attempt: next };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

// AI calls cost money: admin-only, capped per person per 10 minutes on each server instance (same as exam-bank).
const aiHits = new Map<string, number[]>();
function aiLimited(key: string): boolean {
  const now = Date.now();
  const recent = (aiHits.get(key) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  aiHits.set(key, recent);
  return recent.length > 40;
}

async function aiGradeAction(id: string, qid: string): Promise<AiGradeResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI บนเซิร์ฟเวอร์" };
  if (aiLimited(who.by)) return { ok: false, error: "ใช้ AI ถี่เกิน รอสักครู่แล้วลองใหม่" };
  try {
    const attempt = await fetchAttempt(String(id));
    const set = attempt ? await fetchSet(attempt.setId) : null;
    const q = (attempt?.questions ?? set?.questions)?.find((x) => x.qid === qid && x.type !== "mc");
    if (!attempt || !q) return { ok: false, error: "ไม่พบข้อนี้" };
    const value = attempt.answers?.[qid];
    const right = chainCorrect(q, value);
    const answer = (typeof value === "object" ? value.essay : typeof value === "string" ? value : "").trim();
    if (!answer) return { ok: true, score: 0, reason: "ไม่ได้ตอบ" };
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 400,
        messages: [{ role: "user", content: buildGradePrompt(q, answer, right) }]
      })
    });
    if (!res.ok) return { ok: false, error: "AI ใช้ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง" };
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
    return parseGradeReply(text, writtenMax(q.type, right));
  } catch {
    return { ok: false, error: "AI ใช้ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง" };
  }
}

async function setFlagAction(formData: FormData) {
  "use server";
  const who = await editor();
  if (!who.ok) return;
  const set = await fetchSet(String(formData.get("id") || ""));
  if (!set) return;
  const what = String(formData.get("what") || "");
  const now = new Date().toISOString();
  if (what === "release") await saveSet({ ...set, released: !set.released, updatedAt: now });
  else if (what === "open") await saveSet({ ...set, status: set.status === "open" ? "closed" : "open", updatedAt: now });
  else return;
  revalidatePath(`/admin/exam-sets/${set.id}`);
  revalidatePath("/admin/exam-sets");
  revalidatePath("/exam");
  revalidatePath("/");
}

function thaiDateTime(iso: string | null | undefined) {
  const d = new Date(iso || "");
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(d);
}

type PageProps = { params: Promise<{ id: string }>; searchParams?: Promise<{ staff?: string; round?: string }> };

export default async function ExamSetDetailPage({ params, searchParams }: PageProps) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const { id } = await params;
  const sp = searchParams ? await searchParams : {};
  const set = await fetchSet(id).catch(() => null);
  if (!set) notFound();
  const [attempts, rules] = await Promise.all([fetchAttempts({ setId: set.id }).catch(() => []), fetchPassRules()]);

  const now = Date.now();
  const writable = canWrite(user);

  const codes = set.assignAll ? employeeDirectory.map((e) => e.code) : [...set.assignees];
  // คนที่เคยทำแต่ถูกเอาออกจากรายชื่อทีหลัง ก็ยังโชว์
  for (const a of attempts) if (!codes.includes(a.staffCode)) codes.push(a.staffCode);
  const rows = codes.map((code) => {
    const rounds = history(attempts, set.id, code);
    const best = bestAttempt(set, rounds, now);
    const a = best ?? rounds[0];
    return { code, rounds, best, name: displayNameFor(code), attempt: a, state: attemptState(set, a, now) };
  });

  const selected = sp.staff ? rows.find((r) => r.code === sp.staff) : undefined;
  const selAttempt = selected?.rounds.find(a => a.id === sp.round) ?? selected?.attempt;
  const questions = selAttempt?.questions ?? set.questions;
  const ordered: SetQuestion[] = selAttempt
    ? (selAttempt.order.map((qid) => questions.find((q) => q.qid === qid)).filter(Boolean) as SetQuestion[])
    : [];
  if (selAttempt) for (const q of questions) if (!ordered.includes(q)) ordered.push(q);
  const gradedCount = rows.filter((r) => r.state === "graded").length;

  return (
    <main className="page staff-eval exam-bank exam-sets">
      <Link href="/admin/exam-sets" className="back-link">← ชุดข้อสอบทั้งหมด</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ตรวจข้อสอบออนไลน์</p>
          <h2>{set.title}</h2>
          <p>
            {questionCount(set)} ข้อ · {set.durationMin} นาที · เริ่มได้ {thaiDateTime(set.openFrom)} – {thaiDateTime(set.openUntil)} · สร้างโดย {set.createdBy}
          </p>
        </div>
      </section>

      <div className="staff-eval__card">
        <div className="exam-bank__stats">
          <span>{set.status === "open" ? "เปิดอยู่" : "ปิดแล้ว"}</span>
          <span>{set.released ? "ประกาศผลแล้ว พนักงานเห็นคะแนน" : "ยังไม่ประกาศผล"}</span>
          <span>ตรวจแล้ว {gradedCount}/{rows.length}</span>
        </div>
        <p className="staff-eval__muted">
          วิธีคิดคะแนน: ปรนัยถูกข้อละ 1 คะแนน + ข้ออธิบายข้อละ 0–10 คะแนน · เปอร์เซ็นต์ = คะแนนที่ได้ ÷ คะแนนเต็ม × 100
        </p>
        {writable ? (
          <div className="staff-eval__bar">
            <form action={setFlagAction}>
              <input type="hidden" name="id" value={set.id} />
              <input type="hidden" name="what" value="release" />
              <button type="submit" className={`staff-eval__btn${set.released ? "" : " staff-eval__btn--primary"}`}>
                {set.released ? "ซ่อนผลจากพนักงาน" : "ประกาศผลให้พนักงานเห็น"}
              </button>
            </form>
            <form action={setFlagAction}>
              <input type="hidden" name="id" value={set.id} />
              <input type="hidden" name="what" value="open" />
              <button type="submit" className="staff-eval__btn">{set.status === "open" ? "ปิดชุดนี้" : "เปิดอีกครั้ง"}</button>
            </form>
          </div>
        ) : (
          <p className="staff-eval__muted">กำลังดูในมุมคนอื่น บันทึกไม่ได้</p>
        )}
      </div>

      <section className="staff-eval__sec">
        <p className="eyebrow">คนสอบ</p>
        <ul className="exam-sets__people exam-sets__people--wide">
          {rows.map((r) => {
            const t = r.attempt && (r.state === "graded" || r.state === "submitted") ? totals(set, r.attempt) : null;
            return (
              <li key={r.code}>
                <Link href={`/admin/exam-sets/${set.id}?staff=${encodeURIComponent(r.code)}`} aria-current={selected?.code === r.code ? "page" : undefined}>
                  <span className="exam-sets__name">{r.name}</span>
                  <span className="exam-sets__right">
                    {t && r.state === "graded" ? <b>{t.percent}%</b> : null}
                    <span className={`staff-eval__st${r.state === "graded" ? " staff-eval__st--ok" : r.state === "not_started" ? "" : " staff-eval__st--low"}`}>
                      {ATTEMPT_STATE_LABEL[r.state]}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {selected && <section className="exam-history">
        <h3>ประวัติสอบ · {selected.name}</h3>
        {selected.rounds.map(a => <Link key={a.id} href={`?staff=${encodeURIComponent(selected.code)}&round=${encodeURIComponent(a.id)}`} aria-current={selAttempt === a ? "page" : undefined}>
          <span>{thaiDateTime(a.startedAt)}</span>
          <b>{attemptState(set, a, now) === "graded" ? `${selected.best === a ? "ดีที่สุด " : ""}${totals(set, a).percent}%` : ATTEMPT_STATE_LABEL[attemptState(set, a, now)]}</b>
        </Link>)}
      </section>}
      {selected ? (
        selAttempt ? (
          <ExamGrader
            rules={rules}
            key={selAttempt.id}
            name={selected.name}
            attemptId={selAttempt.id}
            questions={ordered}
            initial={selAttempt}
            submitted={isSubmitted(selAttempt, now)}
            startedLabel={thaiDateTime(selAttempt.startedAt)}
            submittedLabel={thaiDateTime(selAttempt.submittedAt || (isSubmitted(selAttempt, now) ? selAttempt.deadlineAt : null))}
            canSave={writable}
            grade={gradeAction}
            aiGrade={aiGradeAction}
          />
        ) : (
          <div className="staff-eval__card"><p className="staff-eval__muted">{selected.name} ยังไม่ได้เริ่มทำ</p></div>
        )
      ) : (
        <p className="staff-eval__muted">กดชื่อพนักงานเพื่อดูคำตอบและตรวจข้ออธิบาย</p>
      )}
    </main>
  );
}
