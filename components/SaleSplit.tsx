"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSaleSplitAction } from "../app/actions/sale-split.ts";

// ปุ่มแบ่งยอดของบิล 1 ใบ: เจ้าของบิลติ๊กเลือกคนที่เข้ากะวันนั้น สาขานั้น แล้วยอดแบ่งเท่ากัน.
export function SaleSplit({ period, refId, full, owner, members, coworkers }: { period: string; refId: string; full: number; owner: string; members: string[]; coworkers: { code: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(members.filter((m) => m !== owner));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!coworkers.length) return null;
  const each = Math.round(full / (picked.length + 1)).toLocaleString("th-TH");

  function save(next: string[]) {
    setError("");
    start(async () => {
      const res = await saveSaleSplitAction(period, refId, next.length ? [owner, ...next] : []);
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) return <button type="button" className="sr-split__open" onClick={() => setOpen(true)}>{members.length > 1 ? "แก้การแบ่งยอด" : "แบ่งยอดบิลนี้"}</button>;
  return (
    <div className="sr-split">
      <p>เลือกคนในกะที่ช่วยขายบิลนี้ ยอดแบ่งเท่ากันทุกคนรวมตัวเอง</p>
      {coworkers.map((c) => (
        <label key={c.code}>
          <input type="checkbox" checked={picked.includes(c.code)} disabled={pending} onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, c.code] : cur.filter((x) => x !== c.code)))} />
          {c.name}
        </label>
      ))}
      <p className="sr-split__sum">{picked.length ? `แบ่ง ${picked.length + 1} คน คนละ ${each} บาท` : "ไม่แบ่ง ยอดเป็นของเจ้าของบิลทั้งหมด"}</p>
      {error ? <p className="sr-split__error" role="alert">{error}</p> : null}
      <div className="sr-split__actions">
        <button type="button" className="is-primary" disabled={pending} onClick={() => save(picked)}>{pending ? "กำลังบันทึก" : "บันทึก"}</button>
        <button type="button" disabled={pending} onClick={() => { setPicked(members.filter((m) => m !== owner)); setError(""); setOpen(false); }}>ยกเลิก</button>
      </div>
    </div>
  );
}
