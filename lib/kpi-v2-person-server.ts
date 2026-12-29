import { isReserveStaff } from "./shift-schedule.ts";
import { fetchSaleSplits } from "./sale-split-store.ts";
import { listStaff } from "./staff-store.ts";
import { applySplits } from "./sales-breakdown.ts";
import "server-only";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { hasStoreHubCreds } from "./storehub-api.ts";
import { STOREHUB_STORES, storeHubEmployees, storeHubSales } from "./storehub-sales-store.ts";
import { isPeriod } from "./peer-review.ts";
import { fetchAllWorkProjects } from "./work-projects-server-store.ts";
import { getGrowthPct, getPersonTargets, getTeachLogs } from "./kpi-v2-person-store.ts";
import { fetchSkillSessions } from "./skill-session-store.ts";
import { profileFromSessions, roundEndIso } from "./skill-sessions.ts";
import { personNumbers, TEACH_BRANCH, type PersonNumbers } from "./kpi-v2-person-numbers.ts";
import { saleRows, salesTargets, bucketKey, type SaleProduct, type SaleTransaction, type Shift } from "./kpi-v2-sales.ts";
import { isWorkingAssignment, type ShiftAssignment } from "./shift-schedule.ts";
const stores = STOREHUB_STORES;
let queue: Promise<void> = Promise.resolve();
const cache = new Map<string, { at: number; value: Promise<Awaited<ReturnType<typeof fetchSales>>> }>();
function salesForPeriod(period: string) { const cached = cache.get(period); if (cached && Date.now() - cached.at < 60000) return cached.value; const value = queue.then(() => fetchSales(period)); queue = value.then(() => undefined, () => undefined); const entry = { at: Date.now(), value }; cache.set(period, entry); value.catch(() => { if (cache.get(period) === entry) cache.delete(period); }); return value; }
export async function loadSalesOverview(period: string) {
  if (!isPeriod(period) || !hasAdminCredentials() || !hasStoreHubCreds()) throw new Error("sales_unavailable");
  const [rawRows, snapshot, growthPct, teamDoc, splits, staffList] = await Promise.all([salesForPeriod(period), adminDb().collection("schedule_shifts").get(), getGrowthPct(period), adminDb().collection("sop_team_targets").doc(period).get().catch(() => undefined), fetchSaleSplits(period).catch(() => new Map<string, string[]>()), listStaff().catch(() => [])]);
  // เป้ายอดขายเป็นของพนักงานใน roster KPI เท่านั้น — เจ้าของที่ลงกะช่วยหน้าร้าน (เนม / แชมป์) ไม่นับกะ ไม่ได้ส่วนแบ่งเป้า (แชมป์สั่ง 22 ธ.ค. 69)
  const roster = new Set(staffList.filter(p => p.active && p.onRoster && p.code).map(p => p.code));
  // บิลที่เจ้าของบิลกดแบ่งยอดให้คนในกะ — แบ่งก่อนรวมยอดรายคน
  const rows = applySplits(rawRows, splits);
  // เป้าร้านของเดือน (หน้าเป้าทีมและกองทุน) — มีค่า = เป้ารายคนแตกจากเป้านี้ตามจำนวนกะ
  const storeTarget = Number(teamDoc?.data()?.revenueTarget) || undefined;
  const shifts: Shift[] = snapshot.docs.map(doc => doc.data()).filter(d => d.assignment && isWorkingAssignment(d.assignment as ShiftAssignment) && d.staffCode && !isReserveStaff(d.staffCode) && (!roster.size || roster.has(String(d.staffCode))) && d.workDate && d.branch).map(d => ({ staffCode: String(d.staffCode), workDate: String(d.workDate), branch: String(d.branch) }));
  const result = salesTargets(shifts, rows, period, growthPct, storeTarget);
  const sales: Record<string, number> = {}; let unnamed = 0, openPrice = 0, storeRevenue = 0;
  for (const row of rows) if (row.workDate.startsWith(period)) { openPrice += row.openPrice || 0; storeRevenue += row.storeRevenue || 0; if (row.staffCode) sales[row.staffCode] = (sales[row.staffCode] || 0) + row.amount; else unnamed += row.amount; }
  return { ...result, sales, unnamed, openPrice, storeRevenue, growthPct, shifts, rows };
}
export async function loadTodaySalesGoal(staffCode: string, date: string) {
  if (!hasAdminCredentials()) throw new Error("schedule_unavailable");
  const snapshot = await adminDb().collection("schedule_shifts").where("staffCode", "==", staffCode).where("workDate", "==", date).get();
  const shift = snapshot.docs.map(doc => doc.data()).find(d => d.branch && d.assignment && isWorkingAssignment(d.assignment as ShiftAssignment));
  if (!shift) return null;
  const overview = await loadSalesOverview(date.slice(0, 7)).catch(() => undefined);
  if (!overview) return { target: undefined, sales: undefined };
  const target = overview.buckets[bucketKey(String(shift.branch), date)]?.target;
  const sales = overview.rows.filter(r => r.staffCode === staffCode && r.workDate === date && r.branch === shift.branch).reduce((sum, r) => sum + r.amount, 0);
  return { target, sales };
}
async function referralCounts(collection: string, period: string, staffCode: string, members: boolean): Promise<number | undefined> {
  const snapshot = await adminDb().collection(collection).where("referredByStaff", "==", staffCode).get();
  const [year, month] = period.split("-").map(Number);
  const from = Date.UTC(year, month - 1, 1) - 7 * 3600000, to = Date.UTC(year, month, 1) - 7 * 3600000;
  let count = 0;
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const raw = data.createdAt;
    const at = typeof raw === "string" ? Date.parse(raw) : raw?.toDate?.().getTime();
    if (!Number.isFinite(at) || at < from || at >= to) continue;
    if (!members || (data.tier && data.status === "active") || data.isLegacyLinked) count++;
  }
  return count;
}
/** กะทำงานจริง (s1/s2) ของเดือน รายคน: ทั้งหมด และเฉพาะเสนาเฟสท์ — ใช้ปรับเป้าสอนเกม */
const shiftCountCache = new Map<string, { at: number; value: Promise<Record<string, { total: number; senafest: number }>> }>();
export function loadShiftCounts(period: string): Promise<Record<string, { total: number; senafest: number }>> {
  const cached = shiftCountCache.get(period);
  if (cached && Date.now() - cached.at < 60000) return cached.value;
  const value = (async () => {
    if (!isPeriod(period) || !hasAdminCredentials()) throw new Error("schedule_unavailable");
    const snapshot = await adminDb().collection("schedule_shifts").where("workDate", ">=", `${period}-01`).where("workDate", "<=", `${period}-31`).get();
    const counts: Record<string, { total: number; senafest: number }> = {};
    for (const doc of snapshot.docs) {
      const d = doc.data();
      if (!d.staffCode || !d.assignment || !isWorkingAssignment(d.assignment as ShiftAssignment)) continue;
      const row = counts[String(d.staffCode)] ||= { total: 0, senafest: 0 };
      row.total++;
      if (d.branch === TEACH_BRANCH) row.senafest++;
    }
    return counts;
  })();
  const entry = { at: Date.now(), value };
  shiftCountCache.set(period, entry);
  value.catch(() => { if (shiftCountCache.get(period) === entry) shiftCountCache.delete(period); });
  return value;
}
export async function loadPersonNumbers(staffCode: string, period: string, position?: import("./kpi-v2-score.ts").Position): Promise<PersonNumbers> {
  if (!isPeriod(period) || !hasAdminCredentials()) throw new Error("person_numbers_unavailable");
  const [targets, projects, logs, overview, members, eventCustomers, skillDoc, shiftCounts, sessions] = await Promise.all([getPersonTargets(period), fetchAllWorkProjects(), getTeachLogs(period), loadSalesOverview(period).catch(() => undefined), referralCounts("users", period, staffCode, true).catch(() => undefined), referralCounts("event_signup_branches", period, staffCode, false).catch(() => undefined), adminDb().collection("sop_skill_levels").doc(staffCode).get().catch(() => undefined), loadShiftCounts(period).catch(() => undefined), fetchSkillSessions(staffCode).catch(() => undefined)]);
  const target = targets[staffCode] || {};
  return personNumbers(staffCode, period, { position, ...(sessions ? { examScores: profileFromSessions(sessions, {}, roundEndIso(period)) } : {}), skillLevels: skillDoc?.exists ? (skillDoc.data()?.levels || {}) : undefined, teachCount: logs.filter(log => log.staffCode === staffCode).length, ...(shiftCounts ? { senafestShifts: shiftCounts[staffCode]?.senafest || 0, totalShifts: shiftCounts[staffCode]?.total || 0 } : {}), productSales: overview ? overview.sales[staffCode] || 0 : undefined, productTarget: overview?.people[staffCode]?.target, members, eventCustomers, targets: target, projects });
}
async function fetchSales(period: string) {
  const [year, month] = period.split("-").map(Number);
  const first = Date.UTC(year, month - 1, 1) - 7 * 3600000, from = first - 56 * 86400000, to = Date.UTC(year, month, 1) - 7 * 3600000;
  // บิลอ่านจากที่เก็บรายวันใน Firestore (lib/storehub-sales-store.ts) — วันที่ปิดแล้วไม่ถาม StoreHub ซ้ำ
  const [employees, staff, sold] = await Promise.all([storeHubEmployees(), adminDb().collection("sop_staff").get(), storeHubSales(from, to)]);
  if (!employees.length) throw new Error("missing_employees");
  const emails = new Map(staff.docs.filter(doc => doc.data().active !== false && doc.data().code && doc.data().displayName).map(doc => [doc.id.toLowerCase(), String(doc.data().code)]));
  const cashiers: Record<string, string> = {};
  for (const employee of employees) { const code = emails.get(String(employee.email || "").toLowerCase()); if (employee.id && code && String(employee.firstName || "").trim().toLowerCase() !== "uplevel") cashiers[employee.id] = code; }
  const transactions: SaleTransaction[] = sold.transactions;
  const products: SaleProduct[] = sold.products;
  return saleRows(transactions, products, cashiers, from, to, stores);
}
