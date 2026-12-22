"use server";
import { revalidatePath } from "next/cache";
import { canWrite, requireUser } from "../../lib/auth.ts";
import { employeeCodeForEmail } from "../../lib/employee-directory.ts";
import { isPeriod } from "../../lib/peer-review.ts";
import { loadSalesOverview } from "../../lib/kpi-v2-person-server.ts";
import { validateSplit } from "../../lib/sales-breakdown.ts";
import { saveSaleSplit } from "../../lib/sale-split-store.ts";

export type SaleSplitResult = { ok: true } | { ok: false; error: string };

/** เจ้าของบิลเลือกว่ายอดบิลนี้แบ่งให้ใครในกะบ้าง (แบ่งเท่ากัน). members ว่าง = ยกเลิกการแบ่ง. */
export async function saveSaleSplitAction(period: string, refId: string, members: string[]): Promise<SaleSplitResult> {
  const user = await requireUser();
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  if (!isPeriod(period) || typeof refId !== "string" || !refId || !Array.isArray(members) || members.some((m) => typeof m !== "string") || members.length > 12) return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  const overview = await loadSalesOverview(period).catch(() => null);
  if (!overview) return { ok: false, error: "ดึงยอดขายจาก StoreHub ไม่ได้ ลองอีกครั้ง" };
  const row = overview.rows.find((r) => r.refId === refId && r.workDate.startsWith(period));
  if (!row) return { ok: false, error: "ไม่พบบิลนี้ในเดือนที่เลือก" };
  const owner = row.split?.owner ?? row.staffCode;
  const onShift = overview.shifts.filter((s) => s.workDate === row.workDate && s.branch === row.branch).map((s) => s.staffCode);
  const checked = validateSplit({ owner, actor: employeeCodeForEmail(user.email) || null, isAdmin: user.role === "admin", members, onShift });
  if (!checked.ok) return checked;
  try {
    await saveSaleSplit({ refId, period, workDate: row.workDate, branch: row.branch, owner: owner!, members: checked.members, by: user.actualEmail, updatedAt: new Date().toISOString() });
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
  revalidatePath("/my-record");
  revalidatePath("/admin/sales-breakdown");
  return { ok: true };
}
