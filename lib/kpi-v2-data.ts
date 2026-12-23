import "server-only";
import { listStaff } from "./staff-store.ts";
import { fetchMistakes, fetchPeerReviews } from "./kpi-v2-store.ts";
import { loadPersonNumbers } from "./kpi-v2-person-server.ts";
import { calculateKpiV2, type StoreNumbers } from "./kpi-v2-score.ts";
import { loadTeamTargets } from "./team-targets-server.ts";

/**
 * ส่วนที่ 4 ของหมวดสร้างรายได้: ยอดขายทั้งร้านเทียบเป้าร้านของเดือน (หน้าเป้าทีม) เต็ม 100.
 * ใช้ตัวเลขเดียวกับแถบ "เป้าส่วนรวม" ในหน้าภาพรวมคะแนน — เป้าแบบนับเฉพาะสินค้าก็นับเฉพาะสินค้า.
 * ยังไม่ได้ตั้งเป้าร้าน หรือโหลดยอดไม่ได้ = ไม่มีคะแนนส่วนนี้ (ไม่ใช่ 0).
 */
export async function storeKpiNumbers(period: string): Promise<StoreNumbers> {
  const team = await loadTeamTargets(period).catch(() => null);
  const target = Number(team?.targets?.revenueTarget) || 0;
  if (!team || !(target > 0)) return {};
  const amount = team.targets?.targetBasis === "product_only" ? team.progress.product : team.progress.store;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return {};
  return { store: Math.min(100, Math.max(0, amount / target * 100)) };
}

export async function monthlyKpiV2(period: string) {
  const [staff, mistakes, reviews, store] = await Promise.all([listStaff(), fetchMistakes(), fetchPeerReviews(period), storeKpiNumbers(period)]);
  const roster = staff.filter(p => p.active && p.onRoster && p.code);
  const numbers = await Promise.all(roster.map(p => loadPersonNumbers(p.code, period, p.position).catch(() => undefined)));
  return calculateKpiV2(period, roster.map((p, i) => ({ code: p.code, branch: p.branch, position: p.position, numbers: numbers[i] })), mistakes, reviews, store)
    .map(row => ({ ...row, name: roster.find(p => p.code === row.person.code)?.name || row.person.code }));
}
