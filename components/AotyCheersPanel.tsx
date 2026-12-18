"use client";

import { useEffect, useState } from "react";
import { cheerDateLabel, type AotyCheerView } from "../lib/aoty-cheers.ts";

type Payload = { candidate?: boolean; locked?: boolean; releaseAt?: number; cheers?: AotyCheerView[] };

/**
 * คำชมจากลูกค้าในงานโหวต Admin of the Year 2026 บนหน้าผลงานของฉัน.
 * เปิดให้อ่านตั้งแต่ 19:00 น. คืนงานเลี้ยง พร้อมชื่อคนเขียน. คนที่ไม่ได้อยู่ในรายชื่อโหวตจะไม่เห็นกล่องนี้.
 */
export function AotyCheersPanel({ staffCode }: { staffCode: string }) {
  const [data, setData] = useState<Payload | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/aoty-cheers?staffCode=${encodeURIComponent(staffCode)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (alive) setData((json as Payload) || { candidate: false }); })
      .catch(() => { if (alive) setData({ candidate: false }); });
    return () => { alive = false; };
  }, [staffCode]);

  if (!data || !data.candidate) return null;
  const cheers = data.cheers || [];

  return (
    <section className="feedback aoty-cheers">
      <div className="feedback__head">
        <p className="self-review__label">คำชมจากลูกค้า · Admin of the Year 2026</p>
        {!data.locked ? <span className="feedback__tally">{cheers.length} ข้อความ</span> : null}
      </div>
      {data.locked ? (
        <p className="self-review__empty">เปิดอ่านได้ตั้งแต่ 19:00 น. วันเสาร์ที่ 19 ธ.ค. หลังประกาศผลบนเวที</p>
      ) : cheers.length === 0 ? (
        <p className="self-review__empty">ยังไม่มีข้อความถึงคนนี้</p>
      ) : (
        <ul className="feedback__list">
          {cheers.map((item) => (
            <li key={item.id} className="feedback__item is-praise">
              <p className="feedback__meta">
                <span className="feedback__kind">จาก {item.from}</span>
                {item.rank ? <span>{item.rank}</span> : null}
                <span>{cheerDateLabel(item.createdAt)}</span>
              </p>
              <p className="feedback__message">{item.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
