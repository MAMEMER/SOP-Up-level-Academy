import { kpiV2Visible } from "../../../lib/launch-gate.ts";
import { SalesProgress } from "../../../components/SalesProgress.tsx";
import Link from "next/link";
import { requireUser } from "../../../lib/auth.ts";
import {
  displayNameFor,
  employeeCodeForEmail,
  employeeCodes,
  employeeDirectory
} from "../../../lib/employee-directory.ts";
import { currentReviewPeriod, getPerformanceScoreRows } from "../../../lib/performance-score-data.ts";
import { fetchChecklistKpiInput } from "../../../lib/checklist-kpi.ts";
import { fetchAttendanceSource } from "../../../lib/planner-kpi.ts";
import { assignedWorkRecordsForDate } from "../../../lib/performance-service-records.ts";
import { assignedWorkFeedForViewer, fetchAssignedWorkFeed } from "../../../lib/assigned-work-feed.ts";
import { formatWorkDate } from "../../../lib/workflow-records.ts";
import { cardStoreWorkflow } from "../../../lib/card-store-workflow.ts";
import { resolveStaffViewSelection } from "../../../lib/staff-view.ts";
import { StaffDocsBanner } from "../../../components/StaffDocsBanner.tsx";
import { StaffScoreCard } from "../../../components/StaffScoreCard.tsx";
import { MyShiftToday } from "../../../components/MyShiftToday.tsx";
import { MyAssignedWork } from "../../../components/MyAssignedWork.tsx";
import { TaskInbox } from "../../../components/TaskInbox.tsx";
import { TaskFocusBoard } from "../../../components/TaskFocusBoard.tsx";
import { DashboardChecklistStatus } from "../../../components/DashboardChecklistStatus.tsx";
import { DashboardTaskSections } from "../../../components/DashboardTaskSections.tsx";
import { DeliveryOrdersBoard } from "../../../components/DeliveryOrdersBoard.tsx";
import { fetchShiftForStaff, syncDeliveryTasks } from "../../../lib/delivery-tasks-server.ts";
import { deliveryTaskVisibleTo, sortDeliveryTasks } from "../../../lib/delivery-tasks.ts";
import { fetchPerformanceDailyStore } from "../../../lib/performance-daily-store.ts";
import { teamRecordName } from "../../../lib/store-config.ts";
import { workBranchFor } from "../../../lib/delivery-tasks-server.ts";

// KPI window follows the calendar: 1st of this month → today (Asia/Bangkok)
const reviewPeriod = () => currentReviewPeriod();

type PageProps = {
  searchParams?: Promise<{ staff?: string }>;
};

export default async function MyViewPage({ searchParams }: PageProps) {
  const user = await requireUser();
  const isOwner = user.role === "admin";
  const showKpiV2 = kpiV2Visible(user.role);
  const selfCode = employeeCodeForEmail(user.email);
  const params = searchParams ? await searchParams : {};

  const { selectedCode, canSwitch } = resolveStaffViewSelection({
    isOwner,
    selfCode,
    requestedCode: params.staff,
    validCodes: employeeCodes
  });

  if (!selectedCode) {
    return (
      <main className="page">
        {showKpiV2 && <SalesProgress compact />}
        <section className="board-hero">
          <div>
            <p className="eyebrow">มุมมองพนักงาน</p>
            <h2>งานของฉัน</h2>
          </div>
        </section>
        <section className="staff-empty">
          <p>ยังไม่พบชื่อพนักงานที่ผูกกับบัญชีนี้ กรุณาแจ้งหัวหน้า</p>
          <small>บัญชี: {user.email}</small>
        </section>
      </main>
    );
  }

  const workDate = formatWorkDate();
  // สาขาที่คนนี้เข้ากะวันนี้ (ไปช่วยอีกสาขาก็เห็นกะ/งานของสาขานั้น) — KPI อ่านรวมทุกสาขาอยู่แล้ว
  const branch = await workBranchFor(selectedCode, workDate);
  const displayName = displayNameFor(selectedCode);

  const period = reviewPeriod();
  const [dailyStore, attendance, feed, checklistKpi] = await Promise.all([
    fetchPerformanceDailyStore(),
    fetchAttendanceSource(branch),
    fetchAssignedWorkFeed(branch, workDate),
    // Without this the checklist KPI treats every scheduled+clocked-in day since go-live as a
    // missing checklist day, over-deducting the Checklist category vs. the admin view.
    // หัวข้อ submitted past its own deadline → -2 each (ส่งช้า) comes back in the same read.
    fetchChecklistKpiInput(branch, period.startDate, period.endDate)
  ]);

  const rows = getPerformanceScoreRows(period.id, dailyStore, attendance, checklistKpi.submittedDays, checklistKpi.lateSubmissions);
  const row = rows.find((item) => item.employeeName === selectedCode);

  const assignedWorkRecords = assignedWorkRecordsForDate(dailyStore.assignedWorkRecords, workDate).filter(
    (record) => record.employeeName === selectedCode || record.employeeName === teamRecordName(branch)
  );
  // Always scope the feed to the selected staff — even for the owner, this page shows
  // exactly what that one employee would see (self-view), never the whole team.
  const assignedWorkFeed = assignedWorkFeedForViewer(feed, { isAdmin: false, employeeCode: selectedCode });

  // งานส่งของ (ออเดอร์เว็บกิลด์) ที่กะของพนักงานคนนี้ต้องส่ง — เห็นได้จาก My View เลย
  // ไม่ต้องกลับไปหน้าหลัก. self-view → isAdmin:false เพื่อกรองเฉพาะงานของกะเขา
  const [deliveryAll, shiftToday] = await Promise.all([
    syncDeliveryTasks(branch),
    fetchShiftForStaff(branch, workDate, selectedCode)
  ]);
  const deliveryTasks = sortDeliveryTasks(
    deliveryAll.filter((task) =>
      deliveryTaskVisibleTo(task, { isAdmin: false, staffCode: selectedCode, shiftToday, today: workDate })
    ),
    workDate
  );

  return (
    <main className="page">
      {showKpiV2 && <SalesProgress compact />}
      <section className="board-hero">
        <div>
          <p className="eyebrow">มุมมองพนักงาน</p>
          <h2>งานของฉัน · {displayName}</h2>
          <p>เช็คลิสต์ · งานที่มอบหมาย · งานส่งต่อ และคะแนนของคุณ ในที่เดียว</p>
        </div>
        <div className="hero-actions">
          <Link href="/checklist" className="primary-action">เปิด Checklist</Link>
        </div>
      </section>

      {canSwitch ? (
        <form className="staff-switch" method="get">
          <label htmlFor="staff">ดูมุมมองของพนักงาน</label>
          <select id="staff" name="staff" defaultValue={selectedCode}>
            {employeeDirectory.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.displayName} ({entry.employmentType === "full_time" ? "Full" : "Part"})
              </option>
            ))}
          </select>
          <button type="submit">ดู</button>
        </form>
      ) : null}

      {/* ทำด่วน: เอกสารประกันสังคม ของพนักงานคนที่กำลังดูอยู่ */}
      <StaffDocsBanner email={employeeDirectory.find((entry) => entry.code === selectedCode)?.email} />

      {/* งานที่ต้องลงมือตอนนี้มาก่อนทุกอย่างเสมอ — คะแนน/ประวัติเลื่อนลงไปอยู่ล่าง (ใบงาน YrTvFzXr) */}
      <TaskFocusBoard branch={branch} staffCode={selectedCode} today={workDate} />

      <MyShiftToday staffCode={selectedCode} branch={branch} workDate={workDate} />

      <MyAssignedWork staffCode={selectedCode} branch={branch} workDate={workDate} />

      {/* งานโปรเจกต์ (หลายวัน) — ขึ้นตรงนี้ด้วยเพื่อเตือนให้ลง progress ของวันนี้ก่อนกลับ */}
      <section className="section-heading">
        <p className="eyebrow">งานที่มอบหมาย</p>
        <h3>แจ้งเตือนงาน — ยังไม่ได้ส่ง</h3>
      </section>
      <TaskInbox branch={branch} staffCode={selectedCode} today={workDate} readOnly={user.isImpersonating} />

      {/* คะแนน = ข้อมูลสรุป ไม่ใช่งานที่ต้องทำ — อยู่ล่างสุดตามใบงาน */}
      {period.startDate.slice(0, 7) >= "2026-12" ? <p><Link href="/my-kpi">ดูคะแนนพื้นฐานและรายการที่ถูกหัก</Link></p> : row ? <StaffScoreCard row={row} periodLabel={reviewPeriod().label} /> : null}

      <DashboardChecklistStatus phases={cardStoreWorkflow} staffCode={selectedCode} branch={branch} />
      {/* เหลือเฉพาะ "งานที่มอบหมาย" — Daily/Stock/Weekly/Monthly ถูกตัดออกเพราะซ้ำกับสรุป
          "คุณมีงานวันนี้" ด้านบน (DashboardChecklistStatus) ทำให้หน้ากระชับขึ้น */}
      <DashboardTaskSections
        phases={cardStoreWorkflow}
        assignedWorkRecords={assignedWorkRecords}
        assignedWorkFeed={assignedWorkFeed}
        workDate={workDate}
        canManageAssignedWork={false}
        staffCode={selectedCode}
        branch={branch}
        sections={["assigned"]}
      />

      {/* งานส่งของ ออเดอร์เว็บกิลด์ — เห็นจาก My View ได้เลย */}
      <DeliveryOrdersBoard
        branch={branch}
        initialTasks={deliveryTasks}
        initialToday={workDate}
        initialShift={shiftToday}
        canAct={!user.isImpersonating}
      />
    </main>
  );
}
