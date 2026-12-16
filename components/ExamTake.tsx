"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Check, ChevronDown, Clock, CloudOff, Cloud, ListChecks, Lock, Save, Send, Timer } from "lucide-react";
import type { Answer, SaveResult, StartResult, SubmitResult, TakePayload } from "../lib/exam-run.ts";
import { QuestionText } from "./QuestionText.tsx";
import { AnswerGuide } from "./AnswerGuide.tsx";

// หน้าทำข้อสอบของพนักงาน. คำตอบเก็บ 2 ที่เสมอ: เครื่องนี้ (localStorage) ทันที + เซิร์ฟเวอร์ (หน่วงสั้นๆ).
// ส่งไปเฉพาะข้อที่เปลี่ยน พร้อมเลขรอบ (rev) ของเซิร์ฟเวอร์ที่เห็นล่าสุด — ถ้าอีกเครื่อง/อีกแท็บแก้ข้อเดียวกันไปแล้ว
// เซิร์ฟเวอร์ตอบ stale แล้วหน้านี้โหลดคำตอบล่าสุดจากเซิร์ฟเวอร์ (ไม่เทียบนาฬิกาเครื่อง).
// เวลานับจากเส้นตายของเซิร์ฟเวอร์ + เวลาเซิร์ฟเวอร์ที่ขอใหม่ตอนเปิดหน้า ปรับนาฬิกาเครื่องไม่ช่วยให้ได้เวลาเพิ่ม.

type Answers = Record<string, Answer>;
type Value = Answer | null;
type SaveState = "saved" | "saving" | "pending" | "offline" | "locked";

type Props = {
  setId: string;
  title: string;
  durationMin: number;
  total: number;
  openUntil: string;
  block: string;
  canStart: boolean;
  readOnly: boolean;
  initial: TakePayload | null;
  start: (setId: string, resume?: string) => Promise<StartResult>;
  save: (attemptId: string, patchJson: string, baseRev: number) => Promise<SaveResult>;
  submit: (attemptId: string, patchJson: string, baseRev: number, auto: boolean) => Promise<SubmitResult>;
};

/** What this phone keeps: unsent changes and the server revision they were made on. */
type LocalDraft = { baseRev: number; pending: Record<string, Value> };

// one key per attempt (deadline is unique per start), so a shared shop phone never mixes two people's answers
const localKey = (attemptKey: string) => `exam-pending-${attemptKey}`;

function readLocal(key: string): LocalDraft | null {
  try {
    const v = JSON.parse(localStorage.getItem(localKey(key)) || "null") as LocalDraft | null;
    return v && v.pending && typeof v.baseRev === "number" ? v : null;
  } catch {
    return null;
  }
}
function writeLocal(key: string, draft: LocalDraft | null) {
  try {
    if (draft && Object.keys(draft.pending).length) localStorage.setItem(localKey(key), JSON.stringify(draft));
    else localStorage.removeItem(localKey(key));
  } catch {
    /* private mode */
  }
}

const isAnswered = (v: Answer | undefined) => typeof v === "object" ? !!v.essay.trim() : typeof v === "number" || !!v?.trim();

function applyPending(base: Answers, pending: Record<string, Value>): Answers {
  const out = { ...base };
  for (const [qid, v] of Object.entries(pending)) {
    if (v === null || v === "") delete out[qid];
    else out[qid] = v;
  }
  return out;
}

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

  const router = useRouter();
  useEffect(() => {
    if (payload || props.canStart || props.readOnly) return;
    const timer = setInterval(() => router.refresh(), 60000);
    return () => clearInterval(timer);
  }, [payload, props.canStart, props.readOnly, router]);

  async function begin() {
    setBusy(true);
    setError("");
    const res = await props.start(props.setId).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setBusy(false);
    if (res.ok) setPayload(res.payload);
    else if ("done" in res && res.done) window.location.reload();
    else setError(res.error);
  }

  if (payload) return <Runner payload={payload} readOnly={props.readOnly} start={props.start} save={props.save} submit={props.submit} />;

  return (
    <div className="staff-eval__wrap exam-take__rules">
      <div className="staff-eval__card">
        <p className="eyebrow">ก่อนเริ่ม</p>
        <h2 className="exam-take__title">{props.title}</h2>
        <ul className="exam-take__rule-list">
          <li><Timer size={18} aria-hidden /> <span>มีเวลา <b>{props.durationMin} นาที</b> นับตั้งแต่กดเริ่ม · {props.total} ข้อ</span></li>
          <li><BookOpen size={18} aria-hidden /> เปิดหนังสือ เปิดคู่มือได้</li>
          <li><Save size={18} aria-hidden /> คำตอบบันทึกอัตโนมัติ ปิดหน้าแล้วกลับมาทำต่อได้ เวลายังเดินต่อ</li>
          <li><Clock size={18} aria-hidden /> หมดเวลาระบบส่งให้เอง</li>
          <li><Lock size={18} aria-hidden /> สอบใหม่ได้หลังจบรอบ 60 นาที นับคะแนนดีที่สุด</li>
        </ul>
        {props.openUntil ? <p className="staff-eval__muted">เริ่มได้ถึง {props.openUntil}</p> : null}
        {props.readOnly ? <p className="staff-eval__muted">กำลังดูในมุมคนอื่น ทำข้อสอบแทนไม่ได้</p> : null}
        {!props.canStart ? <p className="staff-eval__muted">{props.block}</p> : null}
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
  start,
  save,
  submit
}: {
  payload: TakePayload;
  readOnly: boolean;
  start: Props["start"];
  save: Props["save"];
  submit: Props["submit"];
}) {
  const router = useRouter();
  const { setId, questions } = payload;
  const deadline = Date.parse(payload.deadlineAt);
  const store = `${setId}-${payload.deadlineAt}`;

  // ready = synced with the server (fresh clock + latest answers). Everything time-dependent waits for it,
  // so the server HTML and the first client render match.
  const [ready, setReady] = useState(false);
  const offset = useRef(0);
  const [now, setNow] = useState(0);
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [serverAnswers, setServerAnswers] = useState<Answers>(payload.answers);
  const [pendingView, setPendingView] = useState<Record<string, Value>>({});
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [jumpOpen, setJumpOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const rev = useRef(payload.rev);
  const pending = useRef<Record<string, Value>>({});
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  const autoFired = useRef(false);

  const answers = useMemo(() => applyPending(serverAnswers, pendingView), [serverAnswers, pendingView]);

  function setPending(next: Record<string, Value>) {
    pending.current = next;
    setPendingView(next);
    writeLocal(store, { baseRev: rev.current, pending: next });
  }

  /** Loads the attempt from the server; keeps unsent changes only for questions nobody else changed since they were made. */
  const sync = useCallback(
    async (localFirst: boolean, message: string) => {
      const t0 = Date.now();
      const res = await start(setId, payload.attemptId).catch(() => null);
      const t1 = Date.now();
      if (res && !res.ok && res.done) {
        finished.current = true;
        writeLocal(store, null);
        router.refresh();
        return;
      }
      const fresh = res && res.ok ? res.payload : null;
      const p = fresh || payload;
      // server time at the middle of the round trip; without a fresh answer fall back to the page's own time
      offset.current = fresh ? fresh.serverNow - Math.round((t0 + t1) / 2) : payload.serverNow - t0;
      setNow(Date.now() + offset.current);
      const local = localFirst ? readLocal(store) : null;
      const base = localFirst ? local?.baseRev ?? p.rev : rev.current;
      // after a stale save the server copy wins: unsent changes are dropped and the latest answers shown
      const candidate = localFirst ? local?.pending || {} : {};
      const keep: Record<string, Value> = {};
      let dropped = 0;
      for (const [qid, v] of Object.entries(candidate)) {
        if ((p.answerRev[qid] || 0) > base) dropped++;
        else keep[qid] = v;
      }
      rev.current = p.rev;
      setServerAnswers(p.answers);
      setPending(keep);
      if (dropped || message) setNotice(message || "มีคำตอบใหม่กว่าจากอีกเครื่อง ใช้คำตอบล่าสุดจากเซิร์ฟเวอร์แล้ว");
      setReady(true);
      if (localFirst && Object.keys(keep).length) {
        setSaveState("pending");
        schedule(300);
      } else setSaveState("saved");
    },
    [start, setId, store, router, payload] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const flush = useCallback(async () => {
    if (readOnly || finished.current || inFlight.current) return;
    const sent = pending.current;
    if (!Object.keys(sent).length) return;
    inFlight.current = true;
    setSaveState("saving");
    const res = await save(payload.attemptId, JSON.stringify(sent), rev.current).catch((): SaveResult => ({ ok: false, error: "offline", retry: true }));
    inFlight.current = false;
    if (res.ok) {
      rev.current = res.rev;
      // drop what was sent unless it changed again while saving
      const left: Record<string, Value> = {};
      for (const [qid, v] of Object.entries(pending.current)) if (sent[qid] !== v) left[qid] = v;
      setServerAnswers(res.answers);
      setPending(left);
      if (Object.keys(left).length) {
        setSaveState("pending");
        schedule(300);
      } else setSaveState("saved");
      return;
    }
    if (res.locked) {
      finished.current = true;
      setSaveState("locked");
      setError(res.error);
      writeLocal(store, null);
      router.refresh();
      return;
    }
    if (res.stale) {
      await sync(false, res.error);
      return;
    }
    if (res.retry) {
      setSaveState("offline");
      schedule(5000);
      return;
    }
    setSaveState("offline");
    setError(res.error);
  }, [readOnly, save, setId, store, router, sync]);

  const flushRef = useRef(flush);
  flushRef.current = flush;
  function schedule(ms: number) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  }

  useEffect(() => {
    void sync(true, "");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, [ready]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushRef.current();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(pending.current).length && !finished.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function setAnswer(qid: string, value: Answer) {
    if (readOnly || finished.current || !ready) return;
    setPending({ ...pending.current, [qid]: value });
    setNotice("");
    setSaveState("pending");
    schedule(typeof value === "object" && !serverAnswers[qid] ? 0 : 800);
  }

  const doSubmit = useCallback(
    async (auto: boolean) => {
      if (readOnly || finished.current) return;
      setSubmitting(true);
      setError("");
      if (timer.current) clearTimeout(timer.current);
      const res = await submit(payload.attemptId, JSON.stringify(pending.current), rev.current, auto).catch(() => ({
        ok: false as const,
        error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง",
        retry: true
      }));
      if (res.ok) {
        finished.current = true;
        writeLocal(store, null);
        router.replace(`/exam?set=${encodeURIComponent(setId)}&round=${encodeURIComponent(payload.attemptId)}`);
        return;
      }
      setSubmitting(false);
      // network / temporary server problem: keep trying at time-out. Anything else (e.g. no longer assigned): stop and show it.
      if (auto && res.retry) {
        setError(`${res.error} · ระบบจะลองส่งให้อีกครั้ง`);
        setTimeout(() => void doSubmit(true), 5000);
        return;
      }
      setError(res.error);
    },
    [readOnly, submit, setId, store, router]
  );

  const remaining = ready ? deadline - now : Number.POSITIVE_INFINITY;
  useEffect(() => {
    if (!submitting && ready && remaining <= 0 && !autoFired.current && !readOnly) {
      autoFired.current = true;
      void doSubmit(true);
    }
  }, [submitting, ready, remaining, readOnly, doSubmit]);

  const answered = useMemo(() => questions.filter((q) => isAnswered(answers[q.qid])).length, [questions, answers]);
  const unanswered = questions.length - answered;
  const timeUp = ready && remaining <= 0;
  const locked = readOnly || !ready || timeUp || saveState === "locked";

  if (submitting) return <p role="status" aria-live="polite">กำลังตรวจข้อเขียน</p>;

  function jump(i: number) {
    setJumpOpen(false);
    document.getElementById(`exam-q-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="exam-take__run">
      <div className={`exam-take__bar${ready && remaining < 5 * 60_000 ? " is-low" : ""}`}>
        <span className="exam-take__time" aria-live="off">
          <Timer size={18} aria-hidden /> {!ready ? "--:--" : timeUp ? "หมดเวลา" : clock(remaining)}
        </span>
        <button type="button" className="exam-take__count" aria-expanded={jumpOpen} onClick={() => setJumpOpen((v) => !v)}>
          <ListChecks size={17} aria-hidden /> {answered}/{questions.length}
          <ChevronDown size={16} aria-hidden className={jumpOpen ? "is-up" : undefined} />
        </button>
        <span className={`exam-take__save is-${saveState}`} role="status">
          {saveState === "offline" ? <CloudOff size={15} aria-hidden /> : <Cloud size={15} aria-hidden />}
          {ready ? SAVE_LABEL[saveState] : "กำลังโหลดคำตอบล่าสุด…"}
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
      {notice ? <p className="exam-take__notice" role="status">{notice}</p> : null}

      {questions.map((q, i) => {
        const value = answers[q.qid];
        const chain = typeof value === "object" ? value : null;
        const saved = serverAnswers[q.qid];
        const confirmed = typeof saved === "object" ? saved : null;
        const choice = q.type === "chain" ? chain?.choice ?? selected[q.qid] : value;
        return (
          <section key={q.qid} id={`exam-q-${i}`} className="staff-eval__card exam-take__q">
            <p className="exam-take__qmeta">ข้อ {i + 1} · {q.type === "mc" ? "เลือกคำตอบ" : q.type === "chain" ? "เลือกแล้วอธิบาย (10 คะแนน)" : "เขียนอธิบาย (10 คะแนน)"}</p>
            <QuestionText className="exam-take__qtext" text={q.text} type={q.type} game={q.game} />
            {q.type === "essay" ? <AnswerGuide guide={q.guide} /> : null}
            {q.type !== "essay" ? (
              <div className="exam-take__choices" role="radiogroup" aria-label={`ข้อ ${i + 1}`}>
                {q.choices.map((c, k) => {
                  const on = choice === k;
                  return (
                    <button key={k} type="button" role="radio" aria-checked={on} disabled={locked || !!chain} className={on ? "exam-take__choice is-on" : "exam-take__choice"} onClick={() => q.type === "chain" ? setSelected(prev => ({ ...prev, [q.qid]: k })) : setAnswer(q.qid, k)}>
                      <span className="exam-take__dot" aria-hidden>{on ? <Check size={14} /> : null}</span>
                      <span className="exam-take__choice-text">{c}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            {q.type === "chain" && (
              <div className="exam-chain" role="status">
                {!chain ? <>
                  <span>ยืนยันแล้วเปลี่ยนตัวเลือกไม่ได้</span>
                  <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={locked || typeof choice !== "number"}
                    onClick={() => setAnswer(q.qid, { choice: selected[q.qid], essay: "" })}>ยืนยันคำตอบ</button>
                </> : !confirmed ? "กำลังยืนยันคำตอบ…" : <>
                  <span>ยืนยันแล้ว เขียนคำอธิบายได้เลย</span>
                  <p className="exam-take__qtext">{q.essayPrompt}</p>
                  <AnswerGuide guide={q.guide} />
                </>}
              </div>
            )}
            {q.type !== "mc" && (
              <textarea
                className="exam-take__essay"
                aria-label={`คำตอบข้อ ${i + 1}`}
                placeholder={q.type === "chain" && !confirmed ? "" : "พิมพ์คำตอบที่นี่"}
                value={chain?.essay ?? (typeof value === "string" ? value : "")}
                disabled={locked || (q.type === "chain" && !confirmed)}
                maxLength={6000}
                onChange={(e) => setAnswer(q.qid, chain ? { ...chain, essay: e.target.value } : e.target.value)}
              />
            )}
          </section>
        );
      })}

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
          <button type="button" className="staff-eval__btn staff-eval__btn--primary exam-take__start" disabled={submitting || !ready} onClick={() => setConfirm(true)}>
            <Send size={16} aria-hidden /> {submitting ? "กำลังส่ง…" : "ส่งข้อสอบ"}
          </button>
        )
      ) : null}
    </div>
  );
}
