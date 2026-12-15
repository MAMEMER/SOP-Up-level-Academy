import { redirect } from "next/navigation";
import Link from "next/link";
import { ShiftPlanner } from "../../../../components/ShiftPlanner.tsx";
import { StoreAuditPanel } from "../../../../components/StoreAuditPanel.tsx";
import { requireUser } from "../../../../lib/auth.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { branchConfigs } from "../../../../lib/store-config.ts";

export const dynamic = "force-dynamic";

export default async function AdminSchedulePage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");

  // ใครลงกะได้ — ไม่ใช่แค่คนที่อยู่ roster ของ KPI. เจ้าของ (แชมป์ / เนม) เปิดสวิตช์
  // "ลงกะได้" ที่ /admin/staff แล้วมาโผล่ในตารางนี้ โดยไม่ถูกคิดคะแนนหรือหักเงินเดือน.
  const records = await listStaff();
  const staff = records
    .filter((record) => record.active && record.onSchedule && record.code)
    .map((record) => ({
      code: record.code,
      displayName: record.displayName || record.name,
      employmentType: record.employmentType,
      branch: record.branch,
      scoredByKpi: record.onRoster
    }));

  // แถวพนักงานสำรอง — สำหรับคนทดลองงานที่ยังไม่ประจำ ใส่ชื่อเป็นรายวันได้ในตารางเลย
  // ไม่ผูกกับระบบพนักงานจริง ไม่ถูกคิด KPI หรือเงินเดือน
  const reserveStaff = [
    { code: "reserve_1", displayName: "พนักงานสำรอง 1", employmentType: "part_time" as const, branch: branchConfigs[0]?.key ?? "bangkae", scoredByKpi: false },
    { code: "reserve_2", displayName: "พนักงานสำรอง 2", employmentType: "part_time" as const, branch: branchConfigs[0]?.key ?? "bangkae", scoredByKpi: false }
  ];

  const branches = branchConfigs.map((branch) => ({
    key: branch.key,
    label: branch.displayName,
    shortName: branch.shortName,
    tag: branch.tag,
    color: branch.color
  }));

  return (
    <main className="page">
      <Link href="/" className="back-link">← กลับ Dashboard</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">Shift planning</p>
          <h2>ตารางกะการทำงาน</h2>
          <p>
            วางแผนกะรายเดือนทุกสาขา · ดูรวมหรือแยกสาขา · เตือนเมื่อคนไม่พอ ลงซ้อนสองสาขา
            หรือไม่มีคนอยู่ถึงเวลาปิดร้าน
          </p>
        </div>
      </section>
      <ShiftPlanner staff={[...staff, ...reserveStaff]} plannedBy={user.email ?? user.name} branches={branches} />
      {/* เวลาเปิด–ปิดร้านจริงจาก StoreHub — แยกกล่องต่อสาขา */}
      {branchConfigs.map((branch) => (
        <StoreAuditPanel key={branch.key} branch={branch.key} />
      ))}
    </main>
  );
}
