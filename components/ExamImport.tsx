"use client";

import { useState } from "react";
import type { ImportResult } from "../lib/exam-import.ts";

export function ExamImport({ run }: { run: (token?: string) => Promise<ImportResult> }) {
  const [result, setResult] = useState<ImportResult>();
  const [busy, setBusy] = useState(false);
  async function submit(token?: string) {
    setBusy(true);
    try {
      setResult(await run(token));
    } catch {
      setResult({ error: "เชื่อมต่อไม่ได้ กรุณาตรวจยอดอีกครั้ง" });
    } finally {
      setBusy(false);
    }
  }

  const preview = result && "summary" in result ? result : null;
  const s = preview?.summary;
  const button = "staff-eval__btn";
  return <section aria-label="นำเข้าคลังข้อสอบ" style={{ display: "grid", gap: 12, marginBottom: 24, justifyItems: "start", overflowWrap: "anywhere" }}>
    <button className={button} style={{ minHeight: 44, whiteSpace: "normal" }} disabled={busy}
      onClick={() => submit()}>นำเข้าคลังที่เจ้าของตรวจแล้ว (15 ธ.ค.)</button>
    <div role="status">
      {busy ? "กำลังดำเนินการ…" : result && "error" in result ? result.error :
        s && preview ? <>
          <strong>{preview.token ? "ตรวจยอดก่อนบันทึก · จะนำเข้า" : "นำเข้าแล้ว"} {s.total} ข้อ</strong>
          <div>กองปรนัยพร้อมใช้ {s.active} · กองรอตรวจ {s.review} · ตัดข้อความที่ไม่ผ่าน {s.dropped} รายการ</div>
          <div>เลือกแล้วอธิบายรออนุมัติ {s.chains} · ข้ออธิบายที่เพิ่มโจทย์และเสนอเกณฑ์ใหม่ {s.essays} (คงเกณฑ์เดิม)</div>
          <div>นำเข้าแล้วหรือมีข้อซ้ำ {s.already} · ไม่พบรหัสหรือชนิดไม่ตรง {s.unknown.length}</div>
          {!!s.unknown.length && <div>ข้าม {s.unknown.join(", ")}</div>}
        </> : "กดเพื่อดูยอดก่อน ยังไม่มีการบันทึก"}
    </div>
    {!busy && preview && (preview.token === null
      ? <button className={button} style={{ minHeight: 44 }} onClick={() => location.reload()}>โหลดคลังล่าสุด</button>
      : <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {preview.summary.total > 0 && <button className={button + " staff-eval__btn--primary"} style={{ minHeight: 44 }}
          onClick={() => submit(preview.token!)}>ยืนยันนำเข้า {preview.summary.total} ข้อ</button>}
        <button className={button} style={{ minHeight: 44 }} onClick={() => setResult(undefined)}>ปิด</button>
      </div>)}
  </section>;
}
