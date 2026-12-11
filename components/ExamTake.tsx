"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Check, ChevronDown, Clock, CloudOff, Cloud, ListChecks, Lock, Save, Send, Timer } from "lucide-react";
import type { SaveResult, StartResult, SubmitResult, TakePayload } from "../lib/exam-run.ts";

// หน้าทำข้อสอบของพนักงาน. คำตอบเก็บ 2 ที่เสมอ: เครื่องนี้ (localStorage) ทันที + เซิร์ฟเวอร์ (หน่วงสั้นๆ).
// เวลานับจากเส้นตายของเซิร์ฟเวอร์ ปรับนาฬิกาเครื่องไม่ช่วยให้ได้เวลาเพิ่ม.

type Answers = Record<string, number | string>;
type SaveState = "saved" | "saving" | "pending" | "offline" | "locked";

type Props = {
  setId: string;
  title: string;
  durationMin: number;
  total: number;
  openUntil: string;
  canStart: boolean;
  readOnly: boolean;
  initial: TakePayload | null;
  start: (setId: string) => Promise<StartResult>;
  save: (setId: string, answersJson: string, clientTs: number) => Promise<SaveResult>;
  submit: (setId: string, answersJson: string, clientTs: number, auto: boolean) => Promise<SubmitResult>;
};

// one key per attempt (deadline is unique per start), so a shared shop phone never mixes two people's answers
const localKey = (attemptKey: string) => `exam-answers-${attemptKey}`;

function readLocal(setId: string): { answers: Answers; ts: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(localKey(setId)) || "null") as { answers?: Answers; ts?: number } | null;
    return v && v.answers && typeof v.ts === "number" ? { answers: v.answers, ts: v.ts } : null;
  } catch {
    return null;
  }
}
function writeLocal(setId: string, answers: Answers | null, ts = 0) {
  try {
    if (answers) localStorage.setItem(localKey(setId), JSON.stringify({ answers, ts }));
    else localStorage.removeItem(localKey(setId));
  } catch {
    /* private mode */
  }
}

const isAnswered = (v: number | string | undefined) => (typeof v === "number" ? true : String(v ?? "").trim() !== "");

function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "บันทึกแล้ว",
  saving: "กำลังบันทึก…",
  pending: "เก็บในเครื่องแล้ว",
  offline: "เน็ตหลุด เก็บในเครื่องไว้ จะลองส่งใหม่",
  locked: "หมดเวลา"
};

export function ExamTake(props: Props) {
  const [payload, setPayload] = useState<TakePayload | null>(props.initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function begin() {
    setBusy(true);
    setError("");
    const res = await props.start(props.setId).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setBusy(false);
    if (res.ok) setPayload(res.payload);
    else if ("done" in res && res.done) window.location.reload();
    else setError(res.error);
  }

  if (payload) return <Runner payload={payload} readOnly={props.readOnly} save={props.save} submit={props.submit} />;

  return (
    <div className="staff-eval__wrap exam-take__rules">
      <div className="staff-eval__card">
        <p className="eyebrow">ก่อนเริ่ม</p>
        <h2 className="exam-take__title">{props.title}</h2>
        <ul className="exam-take__rule-list">
          <li><Timer size={18} aria-hidden /> มีเวลา <b>{props.durationMin} นาที</b> นับตั้งแต่กดเริ่ม · {props.total} ข้อ</li>
          <li><BookOpen size={18} aria-hidden /> เปิดหนังสือ เปิดคู่มือได้</li>
          <li><Save size={18} aria-hidden /> คำตอบบันทึกอัตโนมัติ ปิดหน้าแล้วกลับมาทำต่อได้ เวลายังเดินต่อ</li>
          <li><Clock size={18} aria-hidden /> หมดเวลาระบบส่งให้เอง</li>
          <li><Lock size={18} aria-hidden /> ส่งแล้วแก้หรือทำใหม่ไม่ได้</li>
        </ul>
        {props.openUntil ? <p className="staff-eval__muted">เริ่มได้ถึง {props.openUntil}</p> : null}
        {props.readOnly ? <p className="staff-eval__muted">กำลังดูในมุมคนอื่น ทำข้อสอบแทนไม่ได้</p> : null}
        {!props.canStart ? <p className="staff-eval__muted">ข้อสอบชุดนี้ยังไม่เปิดหรือปิดไปแล้ว</p> : null}
        {error ? <p className="exam-take__error" role="alert">{error}</p> : null}
        <button
          type="button"
          className="staff-eval__btn staff-eval__btn--primary exam-take__start"
          disabled={busy || props.readOnly || !props.canStart}
          onClick={() => void begin()}
        >
          {busy ? "กำลังเริ่ม…" : "เริ่มทำข้อสอบ"}
        </button>
      </div>
    </div>
  );
}

function Runner({
  payload,
  readOnly,
  save,
  submit
}: {
  payload: TakePayload;
  readOnly: boolean;
  save: Props["save"];
  submit: Props["submit"];
}) {
  const router = useRouter();
  const { setId, questions } = payload;
  const store = `${setId}-${payload.deadlineAt}`;
  const deadline = Date.parse(payload.deadlineAt);
  // server clock − browser clock, so the countdown follows the server deadline
  const offset = useRef(payload.serverNow - Date.now());
  const [now, setNow] = useState(() => Date.now() + offset.current);
  const [answers, setAnswers] = useState<Answers>(payload.answers);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [jumpOpen, setJumpOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const latest = useRef({ answers: payload.answers, ts: payload.clientTs });
  const dirty = useRef(false);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  const autoFired = useRef(false);

  const flush = useCallback(async () => {
    if (readOnly || finished.current || inFlight.current || !dirty.current) return;
    inFlight.current = true;
    dirty.current = false;
    const { answers: a, ts } = latest.current;
    setSaveState("saving");
    const res = await save(setId, JSON.stringify(a), ts).catch(() => ({ ok: false as const, error: "offline" }));
    inFlight.current = false;
    if (res.ok) {
      setSaveState(dirty.current ? "pending" : "saved");
      if (dirty.current) schedule(300);
      return;
    }
    if ("locked" in res && res.locked) {
      finished.current = true;
      setSaveState("locked");
      setError(res.error);
      router.refresh();
      return;
    }
    dirty.current = true;
    setSaveState("offline");
    schedule(5000);
  }, [readOnly, save, setId, router]);

  const flushRef = useRef(flush);
  flushRef.current = flush;
  function schedule(ms: number) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  }

  // restore: answers in this phone that are newer than the server copy win, then get sent up
  useEffect(() => {
    const local = readLocal(store);
    if (local && local.ts > payload.clientTs) {
      latest.current = { answers: local.answers, ts: local.ts };
      setAnswers(local.answers);
      dirty.current = true;
      setSaveState("pending");
      schedule(500);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current && !finished.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);

  function setAnswer(qid: string, value: number | string) {
    if (readOnly || finished.current) return;
    setAnswers((prev) => {
      const next = { ...prev, [qid]: value };
      const ts = Math.max(Date.now(), latest.current.ts + 1);
      latest.current = { answers: next, ts };
      writeLocal(store, next, ts);
      return next;
    });
    dirty.current = true;
    setSaveState("pending");
    schedule(800);
  }

  const doSubmit = useCallback(
    async (auto: boolean) => {
      if (readOnly || finished.current) return;
      setSubmitting(true);
      setError("");
      if (timer.current) clearTimeout(timer.current);
      const { answers: a, ts } = latest.current;
      const res = await submit(setId, JSON.stringify(a), ts, auto).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
      setSubmitting(false);
      if (res.ok) {
        finished.current = true;
        writeLocal(store, null);
        router.refresh();
        return;
      }
      setError(auto ? `${res.error} · ระบบจะลองส่งให้อีกครั้ง` : res.error);
      if (auto) setTimeout(() => void doSubmit(true), 5000);
    },
    [readOnly, submit, setId, router]
  );

  const remaining = deadline - now;
  useEffect(() => {
    if (remaining <= 0 && !autoFired.current && !readOnly) {
      autoFired.current = true;
      void doSubmit(true);
    }
  }, [remaining, readOnly, doSubmit]);

  const answered = useMemo(() => questions.filter((q) => isAnswered(answers[q.qid])).length, [questions, answers]);
  const unanswered = questions.length - answered;
  const timeUp = remaining <= 0;
  const locked = readOnly || timeUp || saveState === "locked";

  function jump(i: number) {
    setJumpOpen(false);
    document.getElementById(`exam-q-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="exam-take__run">
      <div className={`exam-take__bar${remaining < 5 * 60_000 ? " is-low" : ""}`}>
        <span className="exam-take__time" aria-live="off" suppressHydrationWarning>
          <Timer size={18} aria-hidden /> {timeUp ? "หมดเวลา" : clock(remaining)}
        </span>
        <button type="button" className="exam-take__count" aria-expanded={jumpOpen} onClick={() => setJumpOpen((v) => !v)}>
          <ListChecks size={17} aria-hidden /> {answered}/{questions.length}
          <ChevronDown size={16} aria-hidden className={jumpOpen ? "is-up" : undefined} />
        </button>
        <span className={`exam-take__save is-${saveState}`} role="status">
          {saveState === "offline" ? <CloudOff size={15} aria-hidden /> : <Cloud size={15} aria-hidden />}
          {SAVE_LABEL[saveState]}
        </span>
        {jumpOpen ? (
          <div className="exam-take__jump" aria-label="ไปที่ข้อ">
            {questions.map((q, i) => (
              <button key={q.qid} type="button" className={isAnswered(answers[q.qid]) ? "is-done" : undefined} onClick={() => jump(i)} aria-label={`ข้อ ${i + 1}${isAnswered(answers[q.qid]) ? " ตอบแล้ว" : " ยังไม่ตอบ"}`}>
                {i + 1}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <h2 className="exam-take__title">{payload.title}</h2>
      {readOnly ? <p className="staff-eval__muted">กำลังดูในมุมคนอื่น แก้คำตอบไม่ได้</p> : null}

      {questions.map((q, i) => (
        <section key={q.qid} id={`exam-q-${i}`} className="staff-eval__card exam-take__q">
          <p className="exam-take__qmeta">ข้อ {i + 1} · {q.type === "mc" ? "เลือกคำตอบ" : "เขียนอธิบาย (10 คะแนน)"}</p>
          <p className="exam-take__qtext">{q.text}</p>
          {q.type === "mc" ? (
            <div className="exam-take__choices" role="radiogroup" aria-label={`ข้อ ${i + 1}`}>
              {q.choices.map((c, k) => {
                const on = answers[q.qid] === k;
                return (
                  <button key={k} type="button" role="radio" aria-checked={on} disabled={locked} className={on ? "is-on" : undefined} onClick={() => setAnswer(q.qid, k)}>
                    <span className="exam-take__dot" aria-hidden>{on ? <Check size={14} /> : null}</span>
                    <span>{c}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <textarea
              className="exam-take__essay"
              aria-label={`คำตอบข้อ ${i + 1}`}
              placeholder="พิมพ์คำตอบที่นี่"
              value={String(answers[q.qid] ?? "")}
              disabled={locked}
              maxLength={6000}
              onChange={(e) => setAnswer(q.qid, e.target.value)}
            />
          )}
        </section>
      ))}

      {error ? <p className="exam-take__error" role="alert">{error}</p> : null}

      {!readOnly ? (
        confirm ? (
          <div className="staff-eval__card exam-take__confirm">
            <b>ส่งข้อสอบเลยไหม</b>
            <p className="staff-eval__muted">
              {unanswered ? `ยังไม่ได้ตอบ ${unanswered} ข้อ · ` : "ตอบครบทุกข้อแล้ว · "}ส่งแล้วแก้ไม่ได้
            </p>
            <div className="staff-eval__bar">
              <button type="button" className="staff-eval__btn" onClick={() => setConfirm(false)} disabled={submitting}>กลับไปทำต่อ</button>
              <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={submitting} onClick={() => void doSubmit(false)}>
                <Send size={16} aria-hidden /> {submitting ? "กำลังส่ง…" : "ยืนยันส่ง"}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="staff-eval__btn staff-eval__btn--primary exam-take__start" disabled={submitting} onClick={() => setConfirm(true)}>
            <Send size={16} aria-hidden /> {submitting ? "กำลังส่ง…" : "ส่งข้อสอบ"}
          </button>
        )
      ) : null}
    </div>
  );
}
