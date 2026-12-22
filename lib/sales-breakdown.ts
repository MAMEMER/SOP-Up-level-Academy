// แตกยอดขายรายคน: เป้ามาจากไหน + ขายอะไรไปเท่าไรวันไหน (แชมป์สั่ง 22 ธ.ค. 69). logic ล้วน ใช้ตัวเลขชุดเดียวกับ KPI.
import { bucketKey, type SaleRow, type Shift } from "./kpi-v2-sales.ts";

export type Bucket = { sales: number; shifts: number; target: number };
export type TargetLine = { key: string; branch: string; weekend: boolean; shifts: number; perShift: number | null; subtotal: number | null; historyShifts: number; historySales: number };
/** บิลหนึ่งใบในมุมของคนนี้: amount = ส่วนที่นับให้คนนี้ · full = ยอดเต็มของบิล · members = คนที่แบ่งกัน (ว่าง = ไม่ได้แบ่ง) */
export type BillLine = { refId: string; time: string; amount: number; full: number; owner: string | null; members: string[]; summary: string };
export type DayLine = { date: string; branch: string; onShift: boolean; amount: number; bills: number; items: { name: string; quantity: number; amount: number }[]; billList: BillLine[] };

/**
 * แบ่งยอดบิลให้คนในกะ (เจ้าของบิลเป็นคนกด). แบ่งเท่ากันทุกคนที่เลือก รวมเจ้าของบิล.
 * ยอดร้าน (storeRevenue / openPrice) คงไว้ที่แถวแรกแถวเดียว ยอดรวมทั้งร้านจึงไม่เปลี่ยน.
 */
export function applySplits(rows: SaleRow[], splits: Map<string, string[]>): SaleRow[] {
  const out: SaleRow[] = [];
  for (const row of rows) {
    const members = row.refId ? [...new Set(splits.get(row.refId) || [])] : [];
    if (members.length < 2 || !row.staffCode || !members.includes(row.staffCode)) {
      out.push(row);
      continue;
    }
    const n = members.length;
    const ordered = [row.staffCode, ...members.filter((m) => m !== row.staffCode)];
    ordered.forEach((code, i) => out.push({
      ...row,
      staffCode: code,
      amount: row.amount / n,
      storeRevenue: i === 0 ? row.storeRevenue : 0,
      openPrice: i === 0 ? row.openPrice : 0,
      items: (row.items || []).map((item) => ({ name: `${item.name} (แบ่ง ${n} คน)`, quantity: item.quantity, amount: item.amount / n })),
      split: { owner: row.staffCode!, members: ordered, full: row.amount }
    }));
  }
  return out;
}

/** ตรวจคำขอแบ่งยอด — คืนรายชื่อที่จะบันทึก ([] = ยกเลิกการแบ่ง) หรือข้อความ error */
export function validateSplit(input: { owner: string | undefined; actor: string | null; isAdmin: boolean; members: string[]; onShift: string[] }): { ok: true; members: string[] } | { ok: false; error: string } {
  if (!input.owner) return { ok: false, error: "บิลนี้ไม่ได้ล็อกอินชื่อคนขาย แบ่งยอดไม่ได้" };
  if (!input.isAdmin && input.actor !== input.owner) return { ok: false, error: "แบ่งได้เฉพาะบิลของตัวเอง" };
  const others = [...new Set(input.members)].filter((m) => m !== input.owner);
  const outside = others.filter((m) => !input.onShift.includes(m));
  if (outside.length) return { ok: false, error: "แบ่งได้เฉพาะคนที่เข้ากะวันนั้น สาขานั้น" };
  return { ok: true, members: others.length ? [input.owner, ...others] : [] };
}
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
    const day = days.get(key) || { date: row.workDate, branch: row.branch, onShift: myShiftDays.has(row.workDate), amount: 0, bills: 0, items: [], billList: [] };
    day.amount += row.amount;
    if (row.amount > 0) day.bills += 1;
    if (row.refId && row.amount > 0) day.billList.push({ refId: row.refId, time: row.time || "", amount: row.amount, full: row.split?.full ?? row.amount, owner: row.split?.owner ?? row.staffCode ?? null, members: row.split?.members || [], summary: (row.items || []).slice(0, 3).map((item) => item.name.replace(/ \(แบ่ง \d+ คน\)$/, "")).join(", ") });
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
    if (![...days.values()].some((d) => d.date === shift.workDate)) days.set(key, { date: shift.workDate, branch: shift.branch, onShift: true, amount: 0, bills: 0, items: [], billList: [] });
  }
  const dayList = [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.branch.localeCompare(b.branch));
  for (const day of dayList) {
    day.items.sort((a, b) => b.amount - a.amount);
    day.billList.sort((a, b) => a.time.localeCompare(b.time));
  }
  return { target, sold: dayList.reduce((sum, d) => sum + d.amount, 0), shifts: myShiftDays.size, targetLines: input.store ? [] : targetLines, days: dayList, store: input.store };
}

/** ใครเข้ากะวันไหน สาขาไหน ในเดือนนั้น (key = "วันที่:สาขา") — ใช้ทำรายชื่อให้เจ้าของบิลเลือกแบ่งยอด */
export function shiftRoster(shifts: Shift[], period: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const shift of shifts) {
    if (!shift.workDate.startsWith(period)) continue;
    const list = (out[`${shift.workDate}:${shift.branch}`] ||= []);
    if (!list.includes(shift.staffCode)) list.push(shift.staffCode);
  }
  return out;
}
