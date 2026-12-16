"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PlanExam } from "../lib/plan-exam.ts";

type Props = { exam: PlanExam & { generatedAt: string }; branchKey: string; branchName: string };

function thaiTime(iso: string) {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));
}

export function PlanExamView({ exam, branchKey, branchName }: Props) {
  const router = useRouter();
  // คำตอบเก็บในเครื่องต่อสาขาต่อวัน — ปิดหน้าแล้วไม่หาย
  const key = `plan-exam:${branchKey}:${exam.generatedAt.slice(0, 10)}`;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showKey, setShowKey] = useState(false);
  const [armed, setArmed] = useState(false);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState("");

  useEffect(() => {
    try {
      setAnswers(JSON.parse(localStorage.getItem(key) || "{}") as Record<string, string>);
    } catch {
      setAnswers({});
    }
    setLoaded(key);
  }, [key]);
  useEffect(() => {
    if (loaded !== key) return;
    try {
      localStorage.setItem(key, JSON.stringify(answers));
    } catch {
      /* ignore */
    }
  }, [answers, key, loaded]);

  const say = (t: string) => {
    setMsg(t);
    setTimeout(() => setMsg(""), 2200);
  };
  const set = (id: string, v: string) => setAnswers((a) => ({ ...a, [id]: v }));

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
    say("ล้างคำตอบแล้ว");
  }

  return (
    <div className={`plan-exam__wrap${showKey ? " is-key" : ""}`}>
      <p className="plan-exam__muted">ข้อมูลสาขา{branchName} ณ {thaiTime(exam.generatedAt)} · สัปดาห์ 1 = เก่าสุด สัปดาห์ 4 = 7 วันล่าสุด · คำตอบที่พิมพ์เก็บไว้ในเครื่องนี้</p>
      <div className="plan-exam__bar">
        <button type="button" aria-pressed={showKey} onClick={() => setShowKey((v) => !v)}>{showKey ? "ซ่อนเฉลย" : "แสดงเฉลย (คนคุมสอบ)"}</button>
        <button type="button" onClick={() => void copy()}>คัดลอกคำตอบ</button>
        <button type="button" onClick={() => router.refresh()}>ดึงตัวเลขใหม่</button>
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
            <p className="plan-exam__key">ในระบบ <b>{c.stock}</b> · ขาย 4 สัปดาห์ {c.sold4} · 8 สัปดาห์ {c.sold8} · {c.hint}</p>
          ) : null}
        </div>
      ))}

      <h3>ให้คะแนนยังไง</h3>
      <ul className="plan-exam__rules">
        <li><b>เหตุผลประกอบ</b> ติ๊ก 4 ข้อ: อ้างยอดขายจริง · นับของที่กำลังเข้า · คิดอีเวนต์และเซ็ตใหม่ · รวมไม่เกินงบ (คนคุมสอบกำหนดงบเอง ราคาทุนในระบบยังใช้ไม่ได้)</li>
        <li><b>หาสาเหตุสต็อกเพี้ยน</b> นับจากโจทย์ 2 ว่าหาสาเหตุถูกกี่รายการ สาเหตุในเฉลยเดาจากตัวเลข ให้เช็คกับหน้าร้านจริงก่อน</li>
        <li><b>สั่งของแม่น · ของหมดก่อนรอบสั่ง · ของค้าง</b> กดคัดลอกคำตอบเก็บไว้ แล้วเทียบกับยอดขายจริงหลัง 30 และ 60 วัน ค่อยไปกดคะแนนในแบบประเมิน</li>
      </ul>
      <div className={`plan-exam__toast${msg ? " is-show" : ""}`} role="status" aria-live="polite">{msg}</div>
    </div>
  );
}
