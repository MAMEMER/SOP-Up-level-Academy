"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Sparkles, XCircle } from "lucide-react";
import { lintQuestion } from "../lib/exam-bank.ts";
import { ExamResultTable } from "./ExamResultTable.tsx";
import { GameTag } from "./QuestionText.tsx";
import { chainCorrect, writtenMax, examResult, clampEssayScore, type ExamPassRules, type EssayGrade, type ExamAttempt, type SetQuestion } from "../lib/exam-run.ts";
import { AnswerGuide } from "./AnswerGuide.tsx";

type GradeResult = { ok: true; attempt: ExamAttempt } | { ok: false; error: string };
type AiGradeResult = { ok: true; score: number; reason: string } | { ok: false; error: string };

type Props = {
  rules: ExamPassRules;
  name: string;
  attemptId: string;
  questions: SetQuestion[];
  initial: ExamAttempt;
  submitted: boolean;
  startedLabel: string;
  submittedLabel: string;
  canSave: boolean;
  grade: (id: string, gradesJson: string) => Promise<GradeResult>;
  aiGrade: (id: string, qid: string) => Promise<AiGradeResult>;
};

type Row = { score: string; note: string };
type Suggest = { loading?: boolean; score?: number; reason?: string; error?: string };

const L = "กขคงจฉ";
const draftKey = (id: string) => `exam-grade-draft-${id}`;

function rowsFrom(grades: Record<string, EssayGrade> | undefined): Record<string, Row> {
  const out: Record<string, Row> = {};
  for (const [qid, g] of Object.entries(grades || {})) out[qid] = { score: String(g.score), note: g.note || "" };
  return out;
}

export function ExamGrader({ rules, name, attemptId, questions, initial, submitted, startedLabel, submittedLabel, canSave, grade, aiGrade }: Props) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(initial);
  // only the essays edited here; saved grades come from the server copy
  const [changed, setChanged] = useState<Record<string, Row>>({});
  const rows = useMemo(() => ({ ...rowsFrom(attempt.grades), ...changed }), [attempt.grades, changed]);
  const dirty = Object.keys(changed).length > 0;
  const [ai, setAi] = useState<Record<string, Suggest>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  function writeDraft(next: Record<string, Row> | null, baseRev: number) {
    try {
      if (next && Object.keys(next).length) localStorage.setItem(draftKey(attemptId), JSON.stringify({ baseRev, changed: next }));
      else localStorage.removeItem(draftKey(attemptId));
    } catch {
      /* private mode */
    }
  }

  // ร่างคะแนนเก็บในเครื่อง ปิดหน้าไปก็ไม่หาย — แต่ใช้เฉพาะเมื่อร่างทำบนคะแนนชุดเดียวกับที่อยู่ในระบบตอนนี้
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey(attemptId)) || "null") as { baseRev?: number; changed?: Record<string, Row> } | null;
      if (!saved?.changed) return;
      if (saved.baseRev === (initial.gradeRev || 0)) setChanged(saved.changed);
      else {
        localStorage.removeItem(draftKey(attemptId));
        setMsg("คะแนนในระบบถูกแก้หลังจากร่างในเครื่องนี้ จึงไม่ได้ใช้ร่างเก่า");
      }
    } catch {
      /* ignore */
    }
  }, [attemptId, initial.gradeRev]);

  function setRow(qid: string, patch: Partial<Row>) {
    setChanged((prev) => {
      const next = { ...prev, [qid]: { ...(prev[qid] || rows[qid] || { score: "", note: "" }), ...patch } };
      writeDraft(next, attempt.gradeRev || 0);
      return next;
    });
  }

  // live totals from what is typed now (not yet saved)
  const result = useMemo(() => {
    const grades: Record<string, EssayGrade> = {};
    for (const [qid, r] of Object.entries(rows)) {
      const n = Number(r.score);
      if (r.score.trim() !== "" && Number.isFinite(n)) grades[qid] = { score: clampEssayScore(n)!, note: r.note, by: "", at: "" };
    }
    return examResult({ questions }, { answers: attempt.answers || {}, grades, threshold: attempt.threshold }, rules);
  }, [rows, questions, attempt.answers, attempt.threshold, rules]);
  const live = result.overall;

  async function askAi(qid: string) {
    setAi((p) => ({ ...p, [qid]: { loading: true } }));
    const res = await aiGrade(attemptId, qid).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setAi((p) => ({ ...p, [qid]: res.ok ? { score: res.score, reason: res.reason } : { error: res.error } }));
  }

  async function save() {
    setBusy(true);
    setMsg("");
    const res = await grade(attemptId, JSON.stringify(changed)).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setBusy(false);
    if (!res.ok) return setMsg(res.error);
    setAttempt(res.attempt);
    setChanged({});
    writeDraft(null, 0);
    setMsg(res.attempt.gradedAt ? "บันทึกแล้ว ตรวจครบทุกข้อ" : "บันทึกแล้ว ยังมีข้ออธิบายที่ไม่ได้ให้คะแนน");
    router.refresh();
  }

  function undoDraft() {
    setChanged({});
    writeDraft(null, 0);
  }

  return (
    <section className="staff-eval__sec exam-grade">
      <p className="eyebrow">คำตอบของ {name}</p>
      <div className="staff-eval__card staff-eval__sum">
        {result.passed !== null ? <div className="staff-eval__big">{live.percent}<small> %</small></div> : null}
        <div>
          <b>{live.raw} / {live.max} คะแนน</b>
          <div className="staff-eval__parts">
            <span>ปรนัยถูก <b>{live.mcCorrect}</b> / {live.mcTotal}</span>
            {live.essayCount ? <span>อธิบาย <b>{live.essayPoints}</b> / {live.essayMax} (ตรวจแล้ว {live.essayGraded}/{live.essayCount})</span> : null}
          </div>
          <p className="staff-eval__muted">เริ่ม {startedLabel}{submittedLabel ? ` · ส่ง ${submittedLabel}` : " · ยังทำอยู่"}{attempt.submitMode === "auto" || attempt.submitMode === "expired" ? " (หมดเวลา ระบบส่งให้)" : ""}</p>
        </div>
      </div>
      {submitted ? <ExamResultTable result={result} /> : null}
      {!submitted ? <p className="staff-eval__muted">ยังทำไม่เสร็จ ตรวจได้หลังส่งหรือหมดเวลา</p> : null}

      {questions.map((q, i) => {
        const value = attempt.answers?.[q.qid];
        const correct = chainCorrect(q, value);
        const max = writtenMax(q.type, correct);
        const ans = typeof value === "object" ? value.choice : value;
        if (q.type === "mc" || (q.type === "chain" && (typeof value !== "object" || !value.essay.trim()))) {
          const right = ans === q.answer;
          return (
            <div key={q.qid} className="staff-eval__card exam-grade__q">
              <div className="exam-grade__head">
                <span className="exam-bank__meta">ข้อ {i + 1} · {q.cat} · {q.type === "mc" ? "ปรนัย" : right ? "เลือกถูก ไม่ได้เขียนต่อ 2/10" : "เลือกแล้วอธิบาย 0/10"}</span>
                {right ? (
                  <span className="staff-eval__st staff-eval__st--ok"><CheckCircle2 size={14} aria-hidden /> ถูก</span>
                ) : (
                  <span className="staff-eval__st staff-eval__st--low"><XCircle size={14} aria-hidden /> {typeof ans === "number" ? "ผิด" : "ไม่ได้ตอบ"}</span>
                )}
              </div>
              <p className="exam-bank__text">{lintQuestion(q).length > 0 && <span className="exam-bank__pill exam-bank__pill--drop">ต้องแก้</span>} <GameTag game={q.game} />{q.text}</p>
              <ul className="exam-bank__choices">
                {q.choices.map((c, k) => (
                  <li key={k} className={`${k === q.answer ? "is-right" : ""}${k === ans && k !== q.answer ? " exam-grade__wrong" : ""}`}>
                    {L[k]}. {c}
                    {k === ans ? " · คำตอบที่เลือก" : ""}
                  </li>
                ))}
              </ul>
            </div>
          );
        }
        const audit = attempt.grades?.[q.qid];
        const r = rows[q.qid] || { score: "", note: "" };
        const s = ai[q.qid];
        return (
          <div key={q.qid} className="staff-eval__card exam-grade__q">
            <div className="exam-grade__head">
              <span className="exam-bank__meta">ข้อ {i + 1} · {q.cat} · อธิบาย {max} คะแนน</span>
              <span className="staff-eval__st">{attempt.grades?.[q.qid] ? `${attempt.grades[q.qid].score}/${max}` : "ยังไม่ตรวจ"}</span>
            </div>
            <p className="exam-bank__text">{lintQuestion(q).length > 0 && <span className="exam-bank__pill exam-bank__pill--drop">ต้องแก้</span>} <GameTag game={q.game} />{q.text}</p>
            {q.type === "essay" && <AnswerGuide guide={q.guide} hint={false} />}
            {q.type === "chain" && <>
              <p>{correct ? "เลือกถูก 2 คะแนน" : "เลือกผิด 0 คะแนน"} · เขียนได้สูงสุด {max} คะแนน</p>
              <ul className="exam-bank__choices">
                {q.choices.map((c, k) => (
                  <li key={k} className={`${k === q.answer ? "is-right" : ""}${k === ans && k !== q.answer ? " exam-grade__wrong" : ""}`}>
                    {L[k]}. {c}
                    {k === ans ? " · คำตอบที่เลือก" : ""}
                  </li>
                ))}
              </ul>
              <p>{q.essayPrompt}</p>
              <AnswerGuide guide={q.guide} hint={false} />
            </>}
            <div className="exam-grade__answer">
              <small>คำตอบ</small>
              <p>{String(typeof value === "object" ? value.essay : ans ?? "").trim() || "(ไม่ได้ตอบ)"}</p>
            </div>
            {audit?.aiScore !== undefined && <p>AI ให้ {audit.aiScore}/{max} · {audit.aiNote}</p>}
            {audit && audit.by !== "AI" && <p>แอดมินให้ {audit.score}/{max} · {audit.by} · {new Date(audit.at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })} {audit.note}</p>}
            {!audit && submitted && (q.type === "essay" || (typeof value === "object" && value.essay.trim())) && <p>รอแอดมินตรวจ</p>}
            <details className="exam-grade__rubric" open>
              <summary>เกณฑ์ให้คะแนน</summary>
              <p className="exam-bank__explain">{q.explain || "ไม่มีเกณฑ์ในคลัง"}</p>
            </details>
            <div className="exam-grade__inputs">
              <label className="staff-eval__field">
                <span>คะแนน (0–{max})</span>
                <input type="number" inputMode="decimal" min={0} max={max} step={0.5} value={r.score} disabled={!canSave || !submitted} onChange={(e) => setRow(q.qid, { score: e.target.value })} />
              </label>
              <label className="staff-eval__field">
                <span>หมายเหตุสำหรับแอดมิน</span>
                <input type="text" maxLength={500} value={r.note} disabled={!canSave || !submitted} onChange={(e) => setRow(q.qid, { note: e.target.value })} />
              </label>
            </div>
            {canSave && submitted ? (
              <div className="staff-eval__bar">
                <button type="button" className="staff-eval__btn exam-bank__ai" disabled={s?.loading} onClick={() => void askAi(q.qid)}>
                  <Sparkles size={16} aria-hidden /> {s?.loading ? "AI กำลังอ่าน…" : "ให้ AI เสนอคะแนน"}
                </button>
              </div>
            ) : null}
            {s && !s.loading ? (
              <div className="exam-bank__prop">
                {s.error ? (
                  <p className="exam-take__error">{s.error}</p>
                ) : (
                  <>
                    <b>AI เสนอ {s.score}/{max}</b>
                    <p className="staff-eval__muted">{s.reason}</p>
                    <p className="staff-eval__muted">ยังไม่บันทึก กดใช้คะแนนนี้แล้วกดบันทึกคะแนนด้านล่าง</p>
                    <div className="staff-eval__bar">
                      <button type="button" className="staff-eval__btn staff-eval__btn--primary" onClick={() => { setRow(q.qid, { score: String(s.score), note: r.note || s.reason || "" }); setAi((p) => { const n = { ...p }; delete n[q.qid]; return n; }); }}>
                        <Check size={16} aria-hidden /> ใช้คะแนนนี้
                      </button>
                      <button type="button" className="staff-eval__btn" onClick={() => setAi((p) => { const n = { ...p }; delete n[q.qid]; return n; })}>ไม่ใช้</button>
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>
        );
      })}

      {canSave && submitted && live.essayCount ? (
        <div className="staff-eval__card exam-grade__save">
          {msg ? <p className="staff-eval__muted" role="status">{msg}</p> : null}
          {dirty ? <p className="staff-eval__muted">มีคะแนนที่ยังไม่บันทึก (ร่างเก็บในเครื่องไว้แล้ว)</p> : null}
          <div className="staff-eval__bar">
            <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? "กำลังบันทึก…" : "บันทึกคะแนน"}
            </button>
            <button type="button" className="staff-eval__btn" disabled={busy || !dirty} onClick={undoDraft}>ย้อนเป็นที่บันทึกไว้</button>
          </div>
        </div>
      ) : msg ? (
        <p className="staff-eval__muted" role="status">{msg}</p>
      ) : null}
    </section>
  );
}
