"use client";

import { useState } from "react";

export type VariantCheckResult =
  | { error: string }
  | { questions: number; variants: number }
  | { checked: number; removed: number; failed: number; next: string | null; remaining: number };

/** ตรวจคำถามแบบอื่นที่นำเข้า: ดูยอดก่อน → ยืนยัน → เรียกเซิร์ฟเวอร์ทีละ 10 ข้อ. ปิดหน้าไปแล้วกดใหม่ก็ทำต่อจากข้อที่ค้าง. */
export function ExamVariantCheck({ run }: { run: (mode: "count" | "run", after?: string) => Promise<VariantCheckResult> }) {
  const [count, setCount] = useState<{ questions: number; variants: number }>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function preview() {
    setBusy(true);
    setDone(false);
    setStatus("");
    try {
      const res = await run("count");
      if ("error" in res) setStatus(res.error);
      else if ("questions" in res) {
        setCount(res);
        setStatus(res.questions ? "" : "ไม่มีข้อที่ต้องตรวจแล้ว");
      }
    } catch {
      setStatus("เชื่อมต่อไม่ได้ ลองอีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setCount(undefined);
    setStatus("");
    let after = "", checked = 0, removed = 0, failed = 0;
    try {
      for (;;) {
        const res = await run("run", after);
        if ("error" in res) {
          setStatus(`${res.error} · ตรวจไปแล้ว ${checked} ข้อ กดอีกครั้งเพื่อทำต่อ`);
          return;
        }
        if (!("checked" in res)) return;
        checked += res.checked;
        removed += res.removed;
        failed += res.failed;
        setStatus(`ตรวจแล้ว ${checked} ข้อ · เอาแบบที่ไม่ตรงออก ${removed} แบบ · เหลือ ${res.remaining} ข้อ`);
        if (!res.next) break;
        after = res.next;
      }
      setStatus(`เสร็จแล้ว ตรวจ ${checked} ข้อ · เอาแบบที่ไม่ตรงออก ${removed} แบบ${failed ? ` · ตรวจไม่สำเร็จ ${failed} ข้อ (ยังไม่ถูกสุ่ม กดตรวจอีกครั้งได้)` : ""}`);
      setDone(true);
    } catch {
      setStatus(`เชื่อมต่อหลุด · ตรวจไปแล้ว ${checked} ข้อ กดอีกครั้งเพื่อทำต่อ`);
    } finally {
      setBusy(false);
    }
  }

  const button = "staff-eval__btn";
  return <section aria-label="ตรวจคำถามแบบอื่นของข้อเขียน" style={{ display: "grid", gap: 12, marginBottom: 24, justifyItems: "start", overflowWrap: "anywhere" }}>
    <button className={button} style={{ minHeight: 44, whiteSpace: "normal" }} disabled={busy} onClick={preview}>ตรวจคำถามแบบอื่นของข้อเขียน</button>
    <div role="status">
      {busy && !status ? "กำลังดำเนินการ…" : status ||
        (count ? <strong>พบ {count.questions} ข้อ ({count.variants} แบบ) ที่นำเข้าแล้วยังไม่ได้ตรวจว่าตรงกับคำถามจริง · แบบที่ยังไม่ตรวจจะไม่ถูกสุ่มเข้าข้อสอบ</strong>
          : "AI เทียบแบบที่นำเข้ากับคำถามและเกณฑ์จริงทีละข้อ แบบที่ไม่ตรงจะถูกเอาออก (เก็บไว้ดูย้อนหลัง) · กดเพื่อดูยอดก่อน")}
    </div>
    {!busy && count && count.questions > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      <button className={button + " staff-eval__btn--primary"} style={{ minHeight: 44 }} onClick={start}>ยืนยันตรวจ {count.questions} ข้อ</button>
      <button className={button} style={{ minHeight: 44 }} onClick={() => setCount(undefined)}>ปิด</button>
    </div>}
    {!busy && done && <button className={button} style={{ minHeight: 44 }} onClick={() => location.reload()}>โหลดคลังล่าสุด</button>}
  </section>;
}
