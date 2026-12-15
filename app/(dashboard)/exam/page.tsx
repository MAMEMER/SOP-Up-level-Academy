import { randomUUID } from "node:crypto";
import { examShifts } from "../../../lib/exam-shifts.ts";
import { fetchQuestions } from "../../../lib/exam-bank-store.ts";
import Link from "next/link";
import { CheckCircle2, FileText, XCircle } from "lucide-react";
import { canWrite, requireUser } from "../../../lib/auth.ts";
import { employeeCodeForEmail } from "../../../lib/employee-directory.ts";
import {
  ATTEMPT_STATE_LABEL,
  attemptId,
  attemptState,
  deadlineFor,
  isAssigned,
  isExpired,
  isGraded,
  examResult,
  mergeAnswers,
  sanitizePatch,
  scoreMc,
  setIsOpen,
  drawAttempt, forAttempt, staffAnswers, startBlock, history, bestAttempt, questionCount, isSubmitted,
  toStaffQuestions,
  totals,
  type ExamAttempt,
  type ExamSet,
  type SaveResult,
  type StartResult,
  type SubmitResult,
  type TakePayload
} from "../../../lib/exam-run.ts";
import { ExamResultTable } from "../../../components/ExamResultTable.tsx";
import { fetchPassRules, createAttemptOnce, fetchAttempt, fetchAttempts, fetchSet, fetchSets, mutateAttempt } from "../../../lib/exam-run-store.ts";
import { ExamTake } from "../../../components/ExamTake.tsx";

// ข้อสอบออนไลน์ของพนักงาน — ทำบนมือถือ บันทึกอัตโนมัติ หมดเวลาส่งเอง.
// เซิร์ฟเวอร์ตัดเฉลยและเกณฑ์ให้คะแนนออกก่อนส่งให้เบราว์เซอร์เสมอ. ไม่ผูก KPI / เงินเดือน.

export const dynamic = "force-dynamic";

type Staff = { ok: true; staffCode: string; email: string; admin: boolean } | { ok: false; error: string };

async function staffUser(): Promise<Staff> {
  const user = await requireUser();
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น ทำข้อสอบแทนไม่ได้" };
  const staffCode = employeeCodeForEmail(user.email);
  if (!staffCode) return { ok: false, error: "บัญชีนี้ยังไม่ผูกกับรายชื่อพนักงาน แจ้งแอดมิน" };
  return { ok: true, staffCode, email: user.email, admin: user.role === "admin" };
}

function payloadOf(set: ExamSet, attempt: ExamAttempt): TakePayload {
  return {
    attemptId: attempt.id,
    setId: set.id,
    title: set.title,
    deadlineAt: attempt.deadlineAt,
    serverNow: Date.now(),
    questions: toStaffQuestions(forAttempt(set, attempt), attempt.order),
    answers: staffAnswers(attempt.answers || {}),
    rev: attempt.rev || 0,
    answerRev: attempt.answerRev || {}
  };
}

const NOT_YOURS = "ไม่พบข้อสอบชุดนี้";

async function startAction(setId: string, resume?: string): Promise<StartResult> {
  "use server";
  const who = await staffUser();
  if (!who.ok) return who;
  try {
    if (typeof setId !== "string" || setId.includes("/")) return { ok: false, error: NOT_YOURS };
    const set = await fetchSet(setId);
    if (!set || !isAssigned(set, who.staffCode)) return { ok: false, error: NOT_YOURS };
    const rows = history(await fetchAttempts({ staffCode: who.staffCode, setId: set.id }), set.id, who.staffCode);
    const last = rows[0];
    if (resume && (last?.id !== resume || isSubmitted(last, Date.now()))) return { ok: false, error: "รอบนี้สิ้นสุดแล้ว", done: true };
    if (last && !isSubmitted(last, Date.now())) return { ok: true, payload: payloadOf(set, last) };
    const [shifts, bank] = await Promise.all([
      who.admin ? [] : examShifts(who.staffCode, Date.now()),
      set.plan ? fetchQuestions() : []
    ]);
    const now = Date.now();
    if (!setIsOpen(set, now)) return { ok: false, error: "ข้อสอบชุดนี้ยังไม่เปิดหรือปิดไปแล้ว" };
    const block = startBlock(now, set.durationMin, shifts, last);
    if (block) return { ok: false, error: block };
    const questions = drawAttempt(set, bank, randomUUID());
    if (!questions) return { ok: false, error: "จำนวนข้อในคลังไม่พอ แจ้งแอดมิน" };
    // Concurrent starts see the same history length and race for the same create-only document.
    const id = attemptId(set.id, who.staffCode, rows.length + 1);
    const startedAt = new Date(now).toISOString();
    const attempt = await createAttemptOnce({
      id,
      setId: set.id,
      staffCode: who.staffCode,
      email: who.email,
      startedAt,
      deadlineAt: new Date(deadlineFor(now, set.durationMin)).toISOString(),
      questions,
      order: questions.map(q => q.qid),
      answers: {},
      savedAt: startedAt,
      rev: 0,
      answerRev: {},
      submittedAt: null,
      submitMode: null,
      grades: {},
      gradedBy: "",
      gradedAt: null,
      gradeRev: 0
    });
    if (attempt.staffCode !== who.staffCode || attempt.setId !== set.id) return { ok: false, error: NOT_YOURS };
    if (attempt.submittedAt || isExpired(attempt, Date.now())) return { ok: false, error: "ส่งข้อสอบชุดนี้แล้ว", done: true };
    return { ok: true, payload: payloadOf(set, attempt) };
  } catch {
    return { ok: false, error: "เริ่มไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function loadOwn(id: string, staffCode: string): Promise<{ set: ExamSet; id: string } | null> {
  if (typeof id !== "string" || id.includes("/")) return null;
  const attempt = await fetchAttempt(id);
  if (!attempt || attempt.staffCode !== staffCode) return null;
  const set = await fetchSet(attempt.setId);
  if (!set || !isAssigned(set, staffCode)) return null;
  return { set: forAttempt(set, attempt), id: attempt.id };
}

/** Saves only the questions that changed (patch), on top of server revision baseRev. */
async function saveAction(id: string, patchJson: string, baseRev: number): Promise<SaveResult> {
  "use server";
  const who = await staffUser();
  if (!who.ok) return who;
  try {
    const own = await loadOwn(id, who.staffCode);
    if (!own) return { ok: false, error: NOT_YOURS };
    const patch = sanitizePatch(JSON.parse(patchJson), own.set);
    const base = Number(baseRev) || 0;
    let outcome = "ok" as "ok" | "locked" | "stale" | "mine";
    const now = Date.now();
    const res = await mutateAttempt(own.id, (cur) => {
      if (cur.staffCode !== who.staffCode) {
        outcome = "mine";
        return null;
      }
      if (cur.submittedAt || isExpired(cur, now)) {
        outcome = "locked";
        return null;
      }
      const merged = mergeAnswers(cur, patch, base);
      if (merged.conflicts.length) outcome = "stale";
      if (!merged.applied.length) return null;
      return { ...cur, answers: merged.answers, answerRev: merged.answerRev, rev: merged.rev, savedAt: new Date(now).toISOString() };
    });
    if (!res || outcome === "mine") return { ok: false, error: "ยังไม่ได้เริ่มทำข้อสอบ" };
    if (outcome === "locked") return { ok: false, error: "หมดเวลาหรือส่งแล้ว ระบบเก็บคำตอบล่าสุดที่บันทึกได้ไว้แล้ว", locked: true };
    if (outcome === "stale") return { ok: false, error: "มีการแก้คำตอบจากอีกเครื่องหรืออีกแท็บ โหลดคำตอบล่าสุดให้แล้ว ตรวจอีกครั้ง", stale: true };
    return { ok: true, rev: res.rev || 0, answers: staffAnswers(res.answers) };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ", retry: true };
  }
}

async function submitAction(id: string, patchJson: string, baseRev: number, auto: boolean): Promise<SubmitResult> {
  "use server";
  const who = await staffUser();
  if (!who.ok) return who;
  try {
    const own = await loadOwn(id, who.staffCode);
    if (!own) return { ok: false, error: NOT_YOURS };
    const patch = sanitizePatch(JSON.parse(patchJson), own.set);
    const base = Number(baseRev) || 0;
    const now = Date.now();
    let mine = true as boolean;
    const res = await mutateAttempt(own.id, (cur) => {
      if (cur.staffCode !== who.staffCode) {
        mine = false;
        return null;
      }
      if (cur.submittedAt) return null;
      if (isExpired(cur, now)) return { ...cur, submittedAt: cur.deadlineAt, submitMode: "expired" };
      // questions changed on another phone after baseRev keep the server answer
      const merged = mergeAnswers(cur, patch, base);
      return {
        ...cur,
        answers: merged.answers,
        answerRev: merged.answerRev,
        rev: merged.rev,
        savedAt: new Date(now).toISOString(),
        submittedAt: new Date(now).toISOString(),
        submitMode: auto ? "auto" : "manual"
      };
    });
    if (!res || !mine) return { ok: false, error: "ยังไม่ได้เริ่มทำข้อสอบ" };
    return { ok: true };
  } catch {
    return { ok: false, error: "ส่งไม่สำเร็จ ลองอีกครั้ง", retry: true };
  }
}

function thaiDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(d);
}

type PageProps = { searchParams?: Promise<{ set?: string; round?: string }> };

export default async function ExamPage({ searchParams }: PageProps) {
  const user = await requireUser();
  const params = searchParams ? await searchParams : {};
  const staffCode = employeeCodeForEmail(user.email);
  const readOnly = !canWrite(user);
  const now = Date.now();

  const hero = (
    <section className="board-hero">
      <div>
        <p className="eyebrow">ข้อสอบพนักงาน</p>
        <h2>ข้อสอบออนไลน์</h2>
        <p>สอบซ้ำได้หลังจบรอบ 60 นาที นับคะแนนดีที่สุด</p>
      </div>
    </section>
  );

  if (!staffCode) {
    return (
      <main className="page staff-eval exam-take">
        <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
        {hero}
        <div className="staff-eval__card"><p className="staff-eval__muted">บัญชีนี้ยังไม่ผูกกับรายชื่อพนักงาน จึงยังทำข้อสอบไม่ได้ แจ้งแอดมิน</p></div>
      </main>
    );
  }

  const [sets, attempts] = await Promise.all([fetchSets().catch(() => []), fetchAttempts({ staffCode }).catch(() => [])]);
  const mine = sets.filter((s) => isAssigned(s, staffCode));
  const shifts = user.role === "admin" || readOnly ? [] : await examShifts(staffCode, now);
  const chosen = mine.find(s => s.id === params.set);
  if (chosen) {
    const rows = history(attempts, chosen.id, staffCode);
    const attempt = rows.find(a => a.id === params.round && isSubmitted(a, now));
    if (!attempt) {
      const last = rows[0];
      const running = last && !isSubmitted(last, now);
      const best = bestAttempt(chosen, rows, now);
      const counted = best && chosen.released ? examResult(chosen, best, await fetchPassRules()) : null;
      const block = running ? "" : !setIsOpen(chosen, now) ? "ปิดรับสอบแล้ว" : startBlock(now, chosen.durationMin, shifts, last);
      return (
        <main className="page staff-eval exam-take">
          <Link href="/exam" className="back-link">← ข้อสอบทั้งหมด</Link>
          <ExamTake
            key={`${chosen.id}:${last?.id}:${running}`}
            setId={chosen.id}
            title={chosen.title}
            durationMin={chosen.durationMin}
            total={questionCount(chosen)}
            openUntil={thaiDateTime(chosen.openUntil)}
            canStart={!block} block={block}
            readOnly={readOnly}
            initial={running ? payloadOf(chosen, last) : null}
            start={startAction}
            save={saveAction}
            submit={submitAction}
          />
          {!running && rows.length > 0 && <section className="exam-history">
            <h3>ประวัติสอบ</h3>
            {counted && <p>คะแนนดีที่สุด {counted.overall.percent}% · {counted.passed ? "ผ่าน" : "ไม่ผ่าน"}</p>}
            {rows.map(a => <Link key={a.id} href={`/exam?set=${chosen.id}&round=${encodeURIComponent(a.id)}`}>
              <span>{thaiDateTime(a.startedAt)}</span>
              <b>{!isGraded(chosen, a) ? "รอตรวจ" : !chosen.released ? "รอประกาศผล" :
                `${best === a ? "ดีที่สุด " : ""}${totals(chosen, a).percent}%`}</b>
            </Link>)}
          </section>}
        </main>
      );
    }
    const snapshot = forAttempt(chosen, attempt);
    const graded = isGraded(chosen, attempt);
    const showScore = chosen.released && graded && attempt;
    const result = showScore ? examResult(chosen, showScore, await fetchPassRules()) : null;
    const t = result?.overall;
    const perQ = scoreMc(snapshot, attempt.answers || {}).perQ;
    const ordered = toStaffQuestions(snapshot, attempt.order);
    return (
      <main className="page staff-eval exam-take">
        <Link href="/exam" className="back-link">← ข้อสอบทั้งหมด</Link>
        <div className="staff-eval__card exam-take__done">
          <CheckCircle2 size={40} className="exam-take__done-icon" aria-hidden />
          <h2>ส่งข้อสอบแล้ว ขอบคุณ</h2>
          <p className="staff-eval__muted">{chosen.title}{attempt?.submittedAt ? ` · ส่งเมื่อ ${thaiDateTime(attempt.submittedAt)}` : ""}</p>
          {!showScore ? <p className="staff-eval__muted">{graded ? "รอประกาศผล" : "รอตรวจข้อเขียน"} เมื่อประกาศผลแล้วคะแนนจะขึ้นที่หน้านี้</p> : null}
        </div>
        {showScore && t && result ? (
          <>
            <div className="staff-eval__card staff-eval__sum">
              <div className="staff-eval__big">{t.percent}<small> %</small></div>
              <div>
                <b>ได้ {t.raw} จาก {t.max} คะแนน</b>
                <div className="staff-eval__parts">
                  <span>ปรนัย <b>{t.mcCorrect}</b> / {t.mcTotal}</span>
                  {t.essayCount ? <span>อธิบาย <b>{t.essayPoints}</b> / {t.essayMax}</span> : null}
                </div>
              </div>
            </div>
            <ExamResultTable result={result} />
            <div className="staff-eval__card">
              <b>ผลรายข้อ</b>
              <ol className="exam-take__result">
                {ordered.map((q, i) => {
                  const g = attempt.grades?.[q.qid];
                  const value = attempt.answers[q.qid];
                  const key = snapshot.questions.find(x => x.qid === q.qid)!;
                  const chainScore = q.type === "chain" ? totals({ questions: [key] }, { answers: attempt.answers, grades: attempt.grades }).raw : 0;
                  const selected = typeof value === "object" ? value.choice : value;
                  return (
                    <li key={q.qid}>
                      <span className="exam-take__rn">{i + 1}</span>
                      <span className="exam-take__rt">{q.text}
                        {q.choices.map((c, k) => <small key={k} style={{ display: "block" }}>{c}{k === selected && " · คุณเลือก"}{k === key.answer && " · ถูก"}</small>)}
                      </span>
                      {q.type === "mc" ? (
                        perQ[q.qid] ? (
                          <span className="staff-eval__st staff-eval__st--ok"><CheckCircle2 size={14} aria-hidden /> ถูก</span>
                        ) : (
                          <span className="staff-eval__st staff-eval__st--low"><XCircle size={14} aria-hidden /> ผิด</span>
                        )
                      ) : (
                        <span className="staff-eval__st">{q.type === "chain" ? `${chainScore}/10` : g ? `${g.score}/10` : "-"}</span>
                      )}
                      {q.type !== "mc" && g?.note ? <small className="exam-take__note">{g.note}</small> : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          </>
        ) : null}
      </main>
    );
  }

  const visible = mine.filter((s) => attempts.some(a => a.setId === s.id) || setIsOpen(s, now));
  return (
    <main className="page staff-eval exam-take">
      <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
      {hero}
      {readOnly ? <p className="staff-eval__muted">กำลังดูในมุมคนอื่น ทำข้อสอบแทนไม่ได้</p> : null}
      {visible.length === 0 ? (
        <div className="staff-eval__card"><p className="staff-eval__muted">ตอนนี้ยังไม่มีข้อสอบให้ทำ</p></div>
      ) : (
        <div className="exam-take__list">
          {visible.map((s) => {
            const rows = history(attempts, s.id, staffCode);
            const a = rows[0];
            const best = bestAttempt(s, rows, now);
            const block = !setIsOpen(s, now) ? "ปิดรับสอบแล้ว" : startBlock(now, s.durationMin, shifts, a);
            const state = attemptState(s, a, now);
            const label = ATTEMPT_STATE_LABEL[state];
            const t = best && s.released ? totals(s, best) : null;
            return (
              <Link key={s.id} href={`/exam?set=${encodeURIComponent(s.id)}`} className="exam-take__item">
                <FileText size={22} aria-hidden className="exam-take__item-icon" />
                <span className="exam-take__item-body">
                  <b className="exam-take__item-title">{s.title}</b>
                  <span className="staff-eval__muted">
                    {s.durationMin} นาที · {questionCount(s)} ข้อ · ปิด {thaiDateTime(s.openUntil)}
                  </span>
                  <span>{state === "in_progress" ? "ทำต่อ" : block || (a ? "สอบอีกครั้งได้" : "เริ่มสอบได้")}</span>
                  {t && <span>คะแนนดีที่สุด {t.percent}%</span>}
                </span>
                <span className={`staff-eval__st${state === "not_started" || state === "in_progress" ? " staff-eval__st--low" : " staff-eval__st--ok"}`}>
                  {state === "submitted" ? "รอตรวจ" : state === "graded" && !s.released ? "รอประกาศผล" : label}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
