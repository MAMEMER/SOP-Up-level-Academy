import type { PersonSales } from "../lib/sales-breakdown.ts";

// แตกยอดขายของ 1 คน: เป้ามาจากกะไหนบ้าง + ขายอะไรไปวันไหน. ใช้ในหน้าเจ้าของ (/admin/sales-breakdown),
// ผลงานรายคน และหน้าคะแนนของพนักงานเอง.

const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์" };
const dayFmt = new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
export const baht = (n: number) => Math.round(n).toLocaleString("th-TH");
const dayLabel = (date: string) => dayFmt.format(new Date(`${date}T00:00:00+07:00`));

export function SalesMethod({ growthPct }: { growthPct: number }) {
  return (
    <p className="sr-note">
      เป้าของแต่ละคนไม่เท่ากันเพราะคิดจากกะที่ลงไว้ในเดือนนั้น: เป้าต่อกะ = ยอดขายสินค้าเฉลี่ยต่อกะของ 8 สัปดาห์ก่อนหน้า ในสาขาเดียวกันและวันแบบเดียวกัน (วันธรรมดา หรือ เสาร์อาทิตย์)
      {growthPct ? ` บวกเป้าโต ${growthPct}%` : ""} แล้วรวมทุกกะของคนนั้น คนที่ลงกะมากกว่า ลงเสาร์อาทิตย์มากกว่า หรืออยู่สาขาที่ขายดีกว่า เป้าจึงสูงกว่า · ยอดขายนับเฉพาะบิลที่ล็อกอินชื่อตัวเองใน StoreHub ไม่รวมพรีออเดอร์ ค่ากิจกรรม และค่าสมัครสมาชิก
    </p>
  );
}

export function SalesPersonBlock({ data, unnamed = false }: { data: PersonSales; unnamed?: boolean }) {
  const pct = data.target ? Math.round((data.sold / data.target) * 100) : null;
  return (
    <>
      <p className="sr-total">
        <b>{baht(data.sold)}</b>
        <span>
          บาท{unnamed ? " · บิลที่ไม่ได้ล็อกอินชื่อคนขาย ยอดนี้ไม่เข้าใครเลย" : data.target === null ? ` · ${data.shifts} กะ · ยังคิดเป้าไม่ได้ (สาขานี้ยังไม่มียอดย้อนหลังพอ)` : ` จากเป้า ${baht(data.target)} บาท (${pct}%) · ${data.shifts} กะ`}
        </span>
      </p>
      {data.targetLines.length ? (
        <ul className="sr-rows">
          {data.targetLines.map((line) => (
            <li key={line.key} className="is-sub">
              <div>
                <strong>เป้า: {BRANCH_LABEL[line.branch] || line.branch} · {line.weekend ? "เสาร์อาทิตย์" : "วันธรรมดา"} · {line.shifts} กะ × {line.perShift === null ? "ไม่มีข้อมูล" : baht(line.perShift)}</strong>
                <small>8 สัปดาห์ก่อนหน้า ขายได้ {baht(line.historySales)} บาท จาก {line.historyShifts} กะ</small>
              </div>
              <span className="sr-score">{line.subtotal === null ? <em>ไม่มีข้อมูล</em> : baht(line.subtotal)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {data.days.length === 0 ? <p className="sr-empty">เดือนนี้ยังไม่มียอดขาย</p> : (
        <ul className="sr-rows">
          {data.days.map((day) => (
            <li key={`${day.date}:${day.branch}`}>
              <div>
                <strong>{dayLabel(day.date)}</strong>
                <small>{BRANCH_LABEL[day.branch] || day.branch} · {day.bills} บิล{unnamed || day.onShift ? "" : " · ไม่มีกะในตารางวันนี้"}</small>
                {day.items.length ? (
                  <details>
                    <summary>ขายอะไรบ้าง ({day.items.length} รายการ)</summary>
                    <ul className="sr-cats">
                      {day.items.map((item) => (
                        <li key={item.name}><span>{item.name} × {item.quantity}</span><b>{baht(item.amount)}</b></li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
              <span className="sr-score">{day.amount ? baht(day.amount) : <em>ไม่มียอด</em>}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
