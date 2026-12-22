import type { PersonSales, StoreSplit } from "../lib/sales-breakdown.ts";
import { SaleSplit } from "./SaleSplit.tsx";

// แตกยอดขายของ 1 คน: เป้ามาจากกะไหนบ้าง + ขายอะไรไปวันไหน. ใช้ในหน้าเจ้าของ (/admin/sales-breakdown),
// ผลงานรายคน และหน้าคะแนนของพนักงานเอง.

const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์" };
const dayFmt = new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
export const baht = (n: number) => Math.round(n).toLocaleString("th-TH");
const dayLabel = (date: string) => dayFmt.format(new Date(`${date}T00:00:00+07:00`));

export function SalesMethod({ growthPct, store }: { growthPct: number; store?: StoreSplit }) {
  if (store) {
    return (
      <p className="sr-note">
        เป้ารายคนแตกจากเป้าร้าน {baht(store.target)} บาท: หารด้วยจำนวนกะทั้งร้านของเดือนนี้ ({store.shifts} กะ) ได้เป้าต่อกะ {baht(store.perShift)} บาท เท่ากันทุกกะทุกสาขา แล้วคูณจำนวนกะของแต่ละคน
        ใครลงกะมากกว่าเป้าจึงสูงกว่า รวมเป้าทุกคนเท่าเป้าร้านพอดี เพิ่มหรือลดกะกลางเดือนเป้าจะขยับตาม · ยอดขายนับเฉพาะบิลที่ล็อกอินชื่อตัวเองใน StoreHub ไม่รวมพรีออเดอร์ ค่ากิจกรรม และค่าสมัครสมาชิก
      </p>
    );
  }
  return (
    <p className="sr-note">
      เดือนนี้ยังไม่ได้ตั้งเป้าร้าน เป้ารายคนจึงคิดจากกะที่ลงไว้: เป้าต่อกะ = ยอดขายสินค้าเฉลี่ยต่อกะของ 8 สัปดาห์ก่อนหน้า ในสาขาเดียวกันและวันแบบเดียวกัน (วันธรรมดา หรือ เสาร์อาทิตย์)
      {growthPct ? ` บวกเป้าโต ${growthPct}%` : ""} แล้วรวมทุกกะของคนนั้น ตั้งเป้าร้านในหน้าเป้าทีมแล้วระบบจะแตกจากเป้าร้านแทน · ยอดขายนับเฉพาะบิลที่ล็อกอินชื่อตัวเองใน StoreHub ไม่รวมพรีออเดอร์ ค่ากิจกรรม และค่าสมัครสมาชิก
    </p>
  );
}

/** สิ่งที่ต้องใช้โชว์บิลรายใบ + ปุ่มแบ่งยอด. editor = รหัสคนที่กดแบ่งได้ ("*" = แอดมินแก้ได้ทุกบิล · null = ดูอย่างเดียว) */
export type SplitContext = { period: string; viewer: string | null; editor: string | null; names: Record<string, string>; onShift: Record<string, string[]> };

export function SalesPersonBlock({ data, unnamed = false, split }: { data: PersonSales; unnamed?: boolean; split?: SplitContext }) {
  const nameOf = (code: string) => split?.names[code] || code;
  const pct = data.target ? Math.round((data.sold / data.target) * 100) : null;
  return (
    <>
      <p className="sr-total">
        <b>{baht(data.sold)}</b>
        <span>
          บาท{unnamed ? " · บิลที่ไม่ได้ล็อกอินชื่อคนขาย ยอดนี้ไม่เข้าใครเลย" : data.target === null ? ` · ${data.shifts} กะ · ยังคิดเป้าไม่ได้ (สาขานี้ยังไม่มียอดย้อนหลังพอ)` : ` จากเป้า ${baht(data.target)} บาท (${pct}%) · ${data.shifts} กะ`}
        </span>
      </p>
      {data.store && !unnamed && data.target !== null ? (
        <ul className="sr-rows">
          <li className="is-sub">
            <div>
              <strong>เป้า: {data.shifts} กะ × {baht(data.store.perShift)} ต่อกะ</strong>
              <small>เป้าร้าน {baht(data.store.target)} บาท ÷ {data.store.shifts} กะทั้งร้าน</small>
            </div>
            <span className="sr-score">{baht(data.target)}</span>
          </li>
        </ul>
      ) : null}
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
                {split && !unnamed && day.billList.length ? (
                  <details>
                    <summary>บิลรายใบ + แบ่งยอด ({day.billList.length} บิล)</summary>
                    <ul className="sr-bills">
                      {day.billList.map((bill) => {
                        const shared = bill.members.length > 1;
                        const mine = bill.owner === split.viewer;
                        const canEdit = Boolean(bill.owner) && (split.editor === "*" || split.editor === bill.owner);
                        const coworkers = (split.onShift[`${day.date}:${day.branch}`] || []).filter((code) => code !== bill.owner).map((code) => ({ code, name: nameOf(code) }));
                        return (
                          <li key={bill.refId}>
                            <p><b>{bill.time} · {baht(bill.full)} บาท</b>{bill.summary ? ` · ${bill.summary}` : ""}</p>
                            {shared ? <p className="sr-bills__note">{mine ? "แบ่งกับ" : `บิลของ ${nameOf(bill.owner || "")} แบ่งกับ`} {bill.members.filter((m) => m !== bill.owner).map(nameOf).join(", ")} · นับให้คนละ {baht(bill.amount)} บาท</p> : null}
                            {canEdit && bill.owner ? <SaleSplit period={split.period} refId={bill.refId} full={bill.full} owner={bill.owner} members={bill.members} coworkers={coworkers} /> : null}
                            {canEdit && !coworkers.length ? <p className="sr-bills__note">วันนั้นเข้ากะสาขานี้คนเดียว ไม่มีคนให้แบ่ง</p> : null}
                          </li>
                        );
                      })}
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
