"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { StaffPlanExam as Exam } from "../lib/plan-exam.ts";

type SaveResult = { ok: true; savedAt: string; submitted: boolean } | { ok: false; error: string };
type Props = {
  id: string;
  exam: Exam;
  branchName: string;
  initialAnswers: Record<string, string>;
  submitted: boolean;
  canSave: boolean;
  save: (id: string, payload: string, submit: boolean) => Promise<SaveResult>;
};

const thai = (iso: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

export function StaffPlanExam({ id, exam, branchName, initialAnswers, submitted: initialSubmitted, canSave, save }: Props) {
  const key = `my-plan-exam:${id}`;
  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers);
  const [submitted, setSubmitted] = useState(initialSubmitted);
  const [status, setStatus] = useState("");
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(answers);
  latest.current = answers;

  // ร่างในเครื่องกันเน็ตหลุด — ใช้เมื่อมีของที่ยังไม่ได้ส่งขึ้นระบบ
  useEffect(() => {
    if (initialSubmitted) return;
    try {
      const raw = localStorage.getItem(key);
      if (raw) setAnswers({ ...initialAnswers, ...(JSON.parse(raw) as Record<string, string>) });
    } catch {
      /* ignore */
    }
  }, [key, initialAnswers, initialSubmitted]);

  async function push(submit: boolean) {
    if (!canSave) return;
    const res = await save(id, JSON.stringify(latest.current), submit).catch(() => ({ ok: false as const, error: "เน็ตหลุด คำตอบยังอยู่ในเครื่อง ลองอีกครั้ง" }));
    if (!res.ok) {
      setStatus(res.error);
      return false;
    }
    setStatus(`บันทึกแล้ว ${thai(res.savedAt)}`);
    if (res.submitted) {
      setSubmitted(true);
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
    return true;
  }

  function set(k: string, v: string) {
    const next = { ...answers, [k]: v };
    setAnswers(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    setStatus("กำลังบันทึก…");
    clearTimeout(pending.current);
    pending.current = setTimeout(() => void push(false), 1200);
  }

  async function doSubmit() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    clearTimeout(pending.current);
    setBusy(true);
    await push(true);
    setBusy(false);
  }

  const total = exam.order.length + exam.count.length;
  const done = Object.values(answers).filter((v) => v && v.trim()).length;
  const ro = submitted || !canSave;

  return (
    <div className="plan-exam__wrap">
      <p className="plan-exam__muted">สาขา{branchName} · ตัวเลข ณ {thai(exam.generatedAt)} · สัปดาห์ 1 = เก่าสุด สัปดาห์ 4 = 7 วันล่าสุด · ตอบแล้ว {done}/{total} ข้อ</p>
      {submitted ? <p className="plan-exam__done">ส่งคำตอบแล้ว รอหัวหน้าให้คะแนน</p> : <p className="plan-exam__muted" role="status" aria-live="polite">{status || "พิมพ์แล้วบันทึกให้อัตโนมัติ"}</p>}

      <h3>โจทย์ 1 · จะสั่งของกี่ชิ้น</h3>
      <p className="plan-exam__muted">ดูยอดขาย 4 สัปดาห์กับของที่เหลือในระบบ แล้วบอกว่าจะสั่งเพิ่มกี่ชิ้นให้พอขายอีก 4 สัปดาห์ พร้อมเหตุผล ระวัง ตัวเลขในระบบบางตัวไม่ตรงกับของจริง ไปดูของจริงได้</p>
      {exam.order.map((o, i) => (
        <div key={o.id} className="plan-exam__it">
          <div className="plan-exam__ih"><b>{i + 1}. {o.name}</b><span className="plan-exam__muted">ราคาขาย {o.price.toLocaleString("th-TH")} บาท</span></div>
          <div className="plan-exam__wk">
            {o.weeks.map((v, k) => <span key={k}><small>สัปดาห์ {k + 1}</small><b>{v}</b></span>)}
            <span className="is-stock"><small>ในระบบเหลือ</small><b>{o.stock}</b></span>
          </div>
          <label className="plan-exam__in">
            <span>จะสั่งกี่ชิ้น · เพราะอะไร</span>
            <textarea rows={2} readOnly={ro} value={answers[`o:${o.id}`] || ""} placeholder="เช่น 20 ขวด เพราะ…" onChange={(e) => set(`o:${o.id}`, e.target.value)} />
          </label>
        </div>
      ))}

      <h3>โจทย์ 2 · เหลืออันนี้กี่ชิ้น</h3>
      <p className="plan-exam__muted">เดินไปนับของจริงในร้านทีละรายการ แล้วเปิด StoreHub ดูว่าในระบบเหลือเท่าไหร่ ถ้าไม่ตรง บอกว่าคิดว่าเพราะอะไร</p>
      {exam.count.map((c, i) => (
        <div key={c.id} className="plan-exam__it">
          <div className="plan-exam__ih"><b>{i + 1}. {c.name}</b></div>
          <label className="plan-exam__in">
            <span>นับได้จริงกี่ชิ้น · ในระบบเท่าไหร่ · ถ้าไม่ตรง เพราะอะไร</span>
            <textarea rows={2} readOnly={ro} value={answers[`c:${c.id}`] || ""} onChange={(e) => set(`c:${c.id}`, e.target.value)} />
          </label>
        </div>
      ))}

      {submitted ? null : (
        <div className="plan-exam__end">
          <button type="button" disabled={busy || !canSave} onClick={() => void doSubmit()}>
            {busy ? "กำลังส่ง…" : armed ? `กดอีกครั้งเพื่อส่ง (ตอบแล้ว ${done}/${total} ข้อ)` : "ส่งคำตอบ"}
          </button>
          <span className="plan-exam__muted">ส่งแล้วแก้ไม่ได้ ยังไม่ส่งก็ปิดหน้าได้ คำตอบบันทึกไว้แล้ว</span>
        </div>
      )}
    </div>
  );
}

/** ก่อนเริ่ม: น้องกดว่าตอนสอบอยู่สาขาไหน */
export function PlanBranchPicker({ id, branches, start }: { id: string; branches: { key: string; name: string }[]; start: (id: string, branch: string) => Promise<{ ok: true } | { ok: false; error: string }> }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function go(key: string) {
    setBusy(key);
    setErr("");
    const res = await start(id, key).catch(() => ({ ok: false as const, error: "เน็ตหลุด ลองอีกครั้ง" }));
    if (!res.ok) {
      setErr(res.error);
      setBusy("");
      return;
    }
    router.refresh();
  }
  return (
    <div className="plan-exam__wrap">
      <h3>ตอนนี้สอบอยู่สาขาไหน</h3>
      <p className="plan-exam__muted">โจทย์จะใช้ยอดขายและของในร้านของสาขาที่เลือก ต้องเดินไปนับของจริงในร้านนั้น เลือกแล้วเปลี่ยนไม่ได้</p>
      <div className="plan-exam__picker">
        {branches.map((b) => (
          <button key={b.key} type="button" disabled={Boolean(busy)} onClick={() => void go(b.key)}>
            {busy === b.key ? "กำลังสร้างโจทย์…" : `สาขา${b.name}`}
          </button>
        ))}
      </div>
      {err ? <p className="plan-exam__error">{err}</p> : null}
    </div>
  );
}
