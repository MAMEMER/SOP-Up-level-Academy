"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PlanAnswerRecord, PlanExam } from "../lib/plan-exam.ts";

type SaveResult = { ok: true; record: PlanAnswerRecord } | { ok: false; error: string };
type Props = {
  exam: PlanExam & { generatedAt: string };
  branchKey: string;
  branchName: string;
  staff: { code: string; name: string }[];
  /** เปิดคำตอบที่บันทึกไว้ (ให้คะแนนทีหลัง) */
  saved: PlanAnswerRecord | null;
  canSave: boolean;
  save: (staffCode: string, branch: string, payload: string, id?: string) => Promise<SaveResult>;
  assign: (staffCodes: string[], dueAt?: string) => Promise<{ ok: true; names: string[] } | { ok: false; error: string }>;
  /** สต็อกในระบบตอนนี้ (ตอนเปิดดูคำตอบที่บันทึกไว้) */
  stockNow?: Record<string, number | null> | null;
};
type Local = { answers: Record<string, string>; staffCode: string; recordId: string };

function thaiTime(iso: string) {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));
}

export function PlanExamView({ exam, branchKey, branchName, staff, saved, canSave, save, assign, stockNow }: Props) {
  const router = useRouter();
  // คำตอบเก็บในเครื่องต่อสาขาต่อวัน — ปิดหน้าแล้วไม่หาย
  const key = saved ? `plan-exam:saved:${saved.id}` : `plan-exam:${branchKey}:${exam.generatedAt.slice(0, 10)}`;
  const [answers, setAnswers] = useState<Record<string, string>>(saved?.answers || {});
  const [staffCode, setStaffCode] = useState(saved?.staffCode || "");
  const [recordId, setRecordId] = useState(saved?.id || "");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [showKey, setShowKey] = useState(Boolean(saved));
  const [armed, setArmed] = useState(false);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState("");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const p = JSON.parse(raw) as Local | Record<string, string>;
        // แบบเก่าเก็บแค่คำตอบ
        const l: Local = "answers" in p && typeof p.answers === "object" ? (p as Local) : { answers: p as Record<string, string>, staffCode: "", recordId: "" };
        setAnswers(l.answers);
        if (l.staffCode) setStaffCode(l.staffCode);
        if (l.recordId) setRecordId(l.recordId);
        setDirty(true);
      }
    } catch {
      /* ignore */
    }
    setLoaded(key);
  }, [key]);
  useEffect(() => {
    if (loaded !== key) return;
    try {
      localStorage.setItem(key, JSON.stringify({ answers, staffCode, recordId } satisfies Local));
    } catch {
      /* ignore */
    }
  }, [answers, staffCode, recordId, key, loaded]);

  const say = (t: string) => {
    setMsg(t);
    setTimeout(() => setMsg(""), 2200);
  };
  const set = (id: string, v: string) => {
    setAnswers((a) => ({ ...a, [id]: v }));
    setDirty(true);
  };

  const [assignArmed, setAssignArmed] = useState<"" | "one" | "all">("");
  // กำหนดส่ง: ค่าเริ่ม = พรุ่งนี้ 23:59 (เวลาเครื่อง)
  const [due, setDue] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T23:59`;
  });
  async function doAssign(all: boolean) {
    const mode = all ? "all" : "one";
    if (!all && !staffCode) return say("เลือกพนักงานที่จะมอบโจทย์ก่อน");
    if (assignArmed !== mode) {
      setAssignArmed(mode);
      setTimeout(() => setAssignArmed(""), 4000);
      return;
    }
    setAssignArmed("");
    setBusy(true);
    try {
      const dueDate = due ? new Date(due) : null;
      const res = await assign(all ? staff.map((x) => x.code) : [staffCode], dueDate && !Number.isNaN(dueDate.getTime()) ? dueDate.toISOString() : undefined);
      if (!res.ok) return say(res.error);
      say(`มอบโจทย์ให้ ${res.names.join(", ")} แล้ว · แต่ละคนได้สินค้าไม่ซ้ำกัน`);
      router.refresh();
    } catch {
      say("มอบโจทย์ไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  async function doSave() {
    if (!staffCode) return say("เลือกพนักงานที่สอบก่อน");
    setBusy(true);
    try {
      const res = await save(staffCode, branchKey, JSON.stringify({ exam, answers }), recordId || undefined);
      if (!res.ok) return say(res.error);
      setRecordId(res.record.id);
      setDirty(false);
      say(`บันทึกคำตอบของ ${staff.find((x) => x.code === staffCode)?.name || ""} แล้ว · ดูได้ใน "คำตอบที่บันทึกไว้"`);
    } catch {
      say("บันทึกไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    const lines = [
      `โจทย์วางแผนสินค้า · สาขา${branchName} · ข้อมูล ${thaiTime(exam.generatedAt)}`,
      "โจทย์ 1 ใบสั่งของ",
      ...exam.order.map((o, i) => `${i + 1}. ${o.name}: ${answers[`o:${o.id}`] || "-"}`),
      "โจทย์ 2 นับของจริง",
      ...exam.count.map((c, i) => `${i + 1}. ${c.name}: ${answers[`c:${c.id}`] || "-"}`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      say("คัดลอกแล้ว วางใน LINE ได้เลย");
    } catch {
      say("คัดลอกไม่ได้ในเบราว์เซอร์นี้");
    }
  }

  function reset() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 3000);
      return;
    }
    setArmed(false);
    setAnswers({});
    setRecordId(saved?.id || "");
    setDirty(false);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    say("ล้างคำตอบแล้ว");
  }

  return (
    <div className={`plan-exam__wrap${showKey ? " is-key" : ""}`}>
      <p className="plan-exam__muted">ข้อมูลสาขา{branchName} ณ {thaiTime(exam.generatedAt)} · สัปดาห์ 1 = เก่าสุด สัปดาห์ 4 = 7 วันล่าสุด · คำตอบที่พิมพ์เก็บไว้ในเครื่องนี้</p>
      <label className="plan-exam__staff">
        <span>พนักงานที่สอบ</span>
        <select value={staffCode} onChange={(e) => { setStaffCode(e.target.value); setDirty(true); }} disabled={Boolean(saved)}>
          <option value="">เลือกพนักงาน</option>
          {staff.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </label>
      {saved ? <p className="plan-exam__muted">คำตอบที่บันทึกไว้ · คุมสอบ {saved.by} · บันทึกล่าสุด {thaiTime(saved.savedAt)} · ให้คะแนนแล้วไปกดที่ <a href={`/admin/staff-eval?staff=${saved.staffCode}#skills`}>แบบประเมิน › สกิลวางแผนสินค้า</a></p> : null}
      {saved ? null : (
        <div className="plan-exam__assign">
          <label className="plan-exam__staff">
            <span>ส่งได้ถึง (เว้นว่าง = ไม่จำกัดเวลา)</span>
            <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <button type="button" className={assignArmed === "one" ? "is-armed" : undefined} disabled={busy || !canSave} onClick={() => void doAssign(false)}>
            {assignArmed === "one" ? `กดอีกครั้งเพื่อมอบให้ ${staff.find((x) => x.code === staffCode)?.name || ""}` : "มอบโจทย์ให้คนที่เลือก"}
          </button>
          <button type="button" className={assignArmed === "all" ? "is-armed" : undefined} disabled={busy || !canSave} onClick={() => void doAssign(true)}>
            {assignArmed === "all" ? `กดอีกครั้งเพื่อมอบให้ทุกคน (${staff.length} คน)` : "มอบให้ทุกคน"}
          </button>
          <span className="plan-exam__muted">น้องเปิดเมนู "โจทย์วางแผนสินค้า" บนมือถือ กดก่อนว่าสอบอยู่สาขาไหน ระบบสุ่มสินค้าจากสาขานั้นให้แต่ละคนไม่ซ้ำกัน ไม่เห็นเฉลย กดส่งเอง · เฉลยนับของ = สต็อกในระบบตอนน้องกดส่ง · กลับมาตรวจจาก "คำตอบที่บันทึกไว้"</span>
        </div>
      )}
      {saved?.status === "assigned" ? <p className="plan-exam__muted">สถานะ: รอน้องทำ · คำตอบที่เห็นคือที่น้องพิมพ์ไว้ล่าสุด</p> : null}
      {saved?.status === "submitted" && saved.submittedAt ? <p className="plan-exam__muted">สถานะ: น้องส่งแล้ว {thaiTime(saved.submittedAt)}</p> : null}
      <div className="plan-exam__bar">
        <button type="button" className="is-primary" disabled={busy || !canSave} onClick={() => void doSave()}>{busy ? "กำลังบันทึก…" : recordId ? (dirty ? "บันทึกคำตอบ (มีแก้ใหม่)" : "บันทึกแล้ว") : "บันทึกคำตอบ"}</button>
        <button type="button" aria-pressed={showKey} onClick={() => setShowKey((v) => !v)}>{showKey ? "ซ่อนเฉลย" : "แสดงเฉลย (คนคุมสอบ)"}</button>
        <button type="button" onClick={() => void copy()}>คัดลอกคำตอบ</button>
        {saved ? null : <button type="button" onClick={() => router.refresh()}>ดึงตัวเลขใหม่</button>}
        <button type="button" className={armed ? "is-danger" : undefined} onClick={reset}>{armed ? "กดอีกครั้งเพื่อล้าง" : "ล้างคำตอบ"}</button>
      </div>

      <h3>โจทย์ 1 · ใบสั่งของ {exam.order.length} รายการ</h3>
      <p className="plan-exam__muted">ดูยอดขาย 4 สัปดาห์กับของที่เหลือในระบบ แล้วบอกว่าจะสั่งเพิ่มกี่ชิ้นให้พอขายอีก 4 สัปดาห์ พร้อมเหตุผล ระวัง ตัวเลขในระบบบางตัวไม่ตรงกับของจริง · 40 นาที</p>
      {exam.order.map((o, i) => (
        <div key={o.id} className="plan-exam__it">
          <div className="plan-exam__ih"><b>{i + 1}. {o.name}</b><span className="plan-exam__muted">ราคาขาย {o.price.toLocaleString("th-TH")} บาท</span></div>
          <div className="plan-exam__wk">
            {o.weeks.map((v, k) => <span key={k}><small>สัปดาห์ {k + 1}</small><b>{v}</b></span>)}
            <span className="is-stock"><small>ในระบบเหลือ</small><b>{o.stock}</b></span>
          </div>
          <label className="plan-exam__in">
            <span>จะสั่งกี่ชิ้น · เพราะอะไร</span>
            <textarea rows={2} value={answers[`o:${o.id}`] || ""} placeholder="เช่น 20 ขวด เพราะ…" onChange={(e) => set(`o:${o.id}`, e.target.value)} />
          </label>
          {showKey ? (
            <p className="plan-exam__key">
              เฉลย: ขายเฉลี่ย {o.avg} ต่อสัปดาห์ → 4 สัปดาห์ {o.forecast} + เผื่อ 1 สัปดาห์ {o.safety} − มีอยู่ {Math.max(o.stock, 0)} = <b>สั่ง {o.order}</b>
              {o.notes.map((n) => <span key={n}> · {n}</span>)}
            </p>
          ) : null}
        </div>
      ))}

      <h3>โจทย์ 2 · เหลืออันนี้กี่ชิ้น</h3>
      <p className="plan-exam__muted">เดินไปนับของจริงในร้านทีละรายการ ถ้าไม่ตรงกับระบบ ให้บอกว่าคิดว่าเพราะอะไร แล้วเปิด StoreHub หาสาเหตุ · 20 นาที</p>
      {exam.count.map((c, i) => (
        <div key={c.id} className="plan-exam__it">
          <div className="plan-exam__ih"><b>{i + 1}. {c.name}</b></div>
          <label className="plan-exam__in">
            <span>นับได้จริงกี่ชิ้น · ถ้าไม่ตรงระบบ คิดว่าเพราะอะไร</span>
            <textarea rows={2} value={answers[`c:${c.id}`] || ""} onChange={(e) => set(`c:${c.id}`, e.target.value)} />
          </label>
          {showKey ? (
            <p className="plan-exam__key">
              {saved?.stockAtSubmit && c.id in saved.stockAtSubmit ? <>ในระบบตอนน้องส่ง <b>{saved.stockAtSubmit[c.id] ?? "–"}</b> · </> : null}
              {stockNow && c.id in stockNow ? <>ตอนนี้ {stockNow[c.id] ?? "–"} · </> : null}
              ตอนออกโจทย์ {saved?.stockAtSubmit || stockNow ? c.stock : <b>{c.stock}</b>} · ขาย 4 สัปดาห์ {c.sold4} · 8 สัปดาห์ {c.sold8} · {c.hint}
            </p>
          ) : null}
        </div>
      ))}

      <div className="plan-exam__end">
        <button type="button" className="is-primary" disabled={busy || !canSave} onClick={() => void doSave()}>
          {busy ? "กำลังบันทึก…" : recordId ? (dirty ? "บันทึกคำตอบ (มีแก้ใหม่)" : "บันทึกแล้ว") : "บันทึกคำตอบ"}
        </button>
        {!staffCode ? <span className="plan-exam__muted">เลือกพนักงานที่สอบด้านบนก่อนบันทึก</span> : null}
      </div>

      <h3>ให้คะแนนยังไง</h3>
      <ul className="plan-exam__rules">
        <li><b>เหตุผลประกอบ</b> ติ๊ก 4 ข้อ: อ้างยอดขายจริง · นับของที่กำลังเข้า · คิดอีเวนต์และเซ็ตใหม่ · รวมไม่เกินงบ (คนคุมสอบกำหนดงบเอง ราคาทุนในระบบยังใช้ไม่ได้)</li>
        <li><b>หาสาเหตุสต็อกเพี้ยน</b> นับจากโจทย์ 2 ว่าหาสาเหตุถูกกี่รายการ สาเหตุในเฉลยเดาจากตัวเลข ให้เช็คกับหน้าร้านจริงก่อน</li>
        <li><b>สั่งของแม่น · ของหมดก่อนรอบสั่ง · ของค้าง</b> กดบันทึกคำตอบไว้ แล้วกลับมาเปิดจาก "คำตอบที่บันทึกไว้" หลัง 30 และ 60 วัน เทียบกับยอดขายจริง ค่อยไปกดคะแนนในแบบประเมิน</li>
      </ul>
      <div className={`plan-exam__toast${msg ? " is-show" : ""}`} role="status" aria-live="polite">{msg}</div>
    </div>
  );
}
