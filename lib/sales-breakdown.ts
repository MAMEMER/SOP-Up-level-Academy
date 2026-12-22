// แตกยอดขายรายคน: เป้ามาจากไหน + ขายอะไรไปเท่าไรวันไหน (แชมป์สั่ง 22 ธ.ค. 69). logic ล้วน ใช้ตัวเลขชุดเดียวกับ KPI.
import { bucketKey, type SaleRow, type Shift } from "./kpi-v2-sales.ts";

export type Bucket = { sales: number; shifts: number; target: number };
export type TargetLine = { key: string; branch: string; weekend: boolean; shifts: number; perShift: number | null; subtotal: number | null; historyShifts: number; historySales: number };
export type DayLine = { date: string; branch: string; onShift: boolean; amount: number; bills: number; items: { name: string; quantity: number; amount: number }[] };
export type StoreSplit = { target: number; shifts: number; perShift: number };
export type PersonSales = { target: number | null; sold: number; shifts: number; targetLines: TargetLine[]; days: DayLine[]; store?: StoreSplit };

/**
 * เป้าของคนหนึ่ง = รวมเป้าของทุกกะที่ลงไว้ในเดือนนั้น. เป้าต่อกะ = ยอดขายเฉลี่ยต่อกะของ 8 สัปดาห์ก่อนหน้า
 * ในสาขาเดียวกันและวันแบบเดียวกัน (ธรรมดา / เสาร์อาทิตย์) × (1 + % โต). จึงไม่เท่ากันตามจำนวนกะ สาขา และวันที่ลง.
 */
export function personSales(input: { code: string | null; period: string; shifts: Shift[]; rows: SaleRow[]; buckets: Record<string, Bucket>; today?: string; store?: StoreSplit }): PersonSales {
  const { code, period, buckets } = input;
  const myShiftDays = new Map<string, Shift>();
  if (code) for (const shift of input.shifts) if (shift.staffCode === code && shift.workDate.startsWith(period) && !myShiftDays.has(shift.workDate)) myShiftDays.set(shift.workDate, shift);

  const lines = new Map<string, TargetLine>();
  for (const shift of myShiftDays.values()) {
    const key = bucketKey(shift.branch, shift.workDate);
    const bucket = buckets[key];
    const line = lines.get(key) || { key, branch: shift.branch, weekend: key.endsWith(":weekend"), shifts: 0, perShift: bucket ? bucket.target : null, subtotal: bucket ? 0 : null, historyShifts: bucket?.shifts || 0, historySales: bucket?.sales || 0 };
    line.shifts += 1;
    if (line.subtotal !== null && bucket) line.subtotal += bucket.target;
    lines.set(key, line);
  }
  const targetLines = [...lines.values()].sort((a, b) => a.key.localeCompare(b.key));
  const target = input.store && code ? input.store.perShift * myShiftDays.size : targetLines.length && targetLines.every((l) => l.subtotal !== null) ? targetLines.reduce((sum, l) => sum + l.subtotal!, 0) : null;

  const days = new Map<string, DayLine>();
  for (const row of input.rows) {
    if (!row.workDate.startsWith(period) || (code ? row.staffCode !== code : Boolean(row.staffCode))) continue;
    const key = `${row.workDate}:${row.branch}`;
    const day = days.get(key) || { date: row.workDate, branch: row.branch, onShift: myShiftDays.has(row.workDate), amount: 0, bills: 0, items: [] };
    day.amount += row.amount;
    if (row.amount > 0) day.bills += 1;
    for (const item of row.items || []) {
      const same = day.items.find((x) => x.name === item.name);
      if (same) {
        same.quantity += item.quantity;
        same.amount += item.amount;
      } else day.items.push({ ...item });
    }
    days.set(key, day);
  }
  // วันที่มีกะแต่ไม่มียอดเลยก็ต้องเห็น — ไม่งั้นดูไม่ออกว่าวันไหนขายไม่ได้ (กะที่ยังมาไม่ถึงไม่นับ)
  for (const shift of myShiftDays.values()) {
    if (input.today && shift.workDate > input.today) continue;
    const key = `${shift.workDate}:${shift.branch}`;
    if (![...days.values()].some((d) => d.date === shift.workDate)) days.set(key, { date: shift.workDate, branch: shift.branch, onShift: true, amount: 0, bills: 0, items: [] });
  }
  const dayList = [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.branch.localeCompare(b.branch));
  for (const day of dayList) day.items.sort((a, b) => b.amount - a.amount);
  return { target, sold: dayList.reduce((sum, d) => sum + d.amount, 0), shifts: myShiftDays.size, targetLines: input.store ? [] : targetLines, days: dayList, store: input.store };
}
