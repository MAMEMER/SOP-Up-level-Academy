import { kpiV2Visible } from "../../lib/launch-gate.ts";
import { SalesProgress } from "../../components/SalesProgress.tsx";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AssignedDailyList } from "../../components/AssignedDailyList.tsx";
import { SupplyNeedsBanner } from "../../components/SupplyNeedsBanner.tsx";
import { StaffDocsBanner } from "../../components/StaffDocsBanner.tsx";
import { FlowerReminderBanner } from "../../components/FlowerReminderBanner.tsx";
import { MeetingNotesBanner } from "../../components/MeetingNotesBanner.tsx";
import { MistakeLogBanner } from "../../components/MistakeLogBanner.tsx";
import { ExamBanner } from "../../components/ExamBanner.tsx";
import { TaskInbox } from "../../components/TaskInbox.tsx";
import { TodayTaskList } from "../../components/TodayTaskList.tsx";
import { MyShiftToday } from "../../components/MyShiftToday.tsx";
import { cardStoreWorkflow } from "../../lib/card-store-workflow.ts";
import { requireUser } from "../../lib/auth.ts";
import { employeeCodeForEmail } from "../../lib/employee-directory.ts";
import { fetchAssignedWorkRecords } from "../../lib/performance-service-records.ts";
import { assignedWorkFeedForViewer, fetchAssignedWorkFeed } from "../../lib/assigned-work-feed.ts";
import { weeklyEventsActiveOn } from "../../lib/weekly-event-tasks.ts";
import { DeliveryOrdersBoard } from "../../components/DeliveryOrdersBoard.tsx";
import { needsOrderFeedRead } from "../../lib/customer-orders-server.ts";
import { OrdersTodoCard } from "../../components/OrdersTodoCard.tsx";
import { ParcelOrdersBoard } from "../../components/ParcelOrdersBoard.tsx";
import { fetchShiftForStaff, syncDeliveryTasks, workBranchFor } from "../../lib/delivery-tasks-server.ts";
import { DELIVERY_BRANCH, deliveryTaskState, deliveryTaskVisibleTo, sortDeliveryTasks, type DeliveryTask } from "../../lib/delivery-tasks.ts";
import { TodaySummary } from "../../components/TodaySummary.tsx";
import { formatWorkDate } from "../../lib/workflow-records.ts";
import { resolveEmployeeByEmail } from "../../lib/employee-directory.ts";
import { teamRecordName } from "../../lib/store-config.ts";
import { GymOnlineTestBanner } from "../../components/GymOnlineTestBanner.tsx";

// หน้าแรก = "งานที่มอบหมายให้ฉัน" เป็นหลัก แยกเป็น 3 ประเภทให้ชัด (รายวัน · งานประจำ/เป็นรอบ ·
// งานโปรเจกต์) แล้วต่อด้วยออเดอร์ที่ต้องส่ง. รายการรวมยาวๆ ของทั้งร้านย้ายไปอยู่หน้าของมันเอง
// (/checklist, /tasks) เพราะซ้ำกันและดันงานของตัวเองตกจอ.
export default async function HomePage() {
  const startedAt = performance.now();
  const user = await requireUser();
  const workDate = formatWorkDate();
  const employeeCode = employeeCodeForEmail(user.email);
  const staffCode = resolveEmployeeByEmail(user.email);
  // Start independent reads now. Only branch-specific queries wait for the roster.
  const branchPromise = workBranchFor(staffCode, workDate);
  const recordsPromise = fetchAssignedWorkRecords(workDate);
  const shiftPromise = branchPromise.then((branch) => staffCode ? fetchShiftForStaff(branch, workDate, staffCode) : null);
  const feedPromise = branchPromise.then(async (branch) => {
    const items = employeeCode ? await fetchAssignedWorkFeed(branch, workDate, employeeCode) : [];
    return assignedWorkFeedForViewer(items, { isAdmin: false, employeeCode });
  });

  // Sync can create delivery tasks, so only run it for the delivery branch.
  const deliveryTasksPromise = branchPromise.then(async (branch) => {
    if (branch !== DELIVERY_BRANCH) return [];
    const [tasks, shiftToday] = await Promise.all([
      syncDeliveryTasks(new Date(), needsOrderFeedRead()).catch(() => [] as DeliveryTask[]),
      shiftPromise.catch(() => null)
    ]);
    return sortDeliveryTasks(
      tasks.filter((task) => deliveryTaskVisibleTo(task, {
        isAdmin: user.role === "admin",
        staffCode: staffCode ?? null,
        shiftToday,
        today: workDate
      })),
      workDate
    );
  });
  const shiftData = Promise.all([branchPromise, shiftPromise]);
  const summaryData = Promise.all([shiftData, feedPromise]);
  const dailyData = Promise.all([branchPromise, recordsPromise, feedPromise]);

  // Measure page-owned reads through the last result without holding up the shell.
  void Promise.allSettled([summaryData, dailyData, deliveryTasksPromise]).then(() => {
    console.info(`[home-data] route=/ ms=${Math.round(performance.now() - startedAt)}`);
  });

  return (
    <main className="page">
      <GymOnlineTestBanner />
      <section className="board-hero apple-store-hero">
        <div>
          <p className="eyebrow">หน้าหลัก</p>
          <h2>งานของฉันวันนี้</h2>
          <p>งานที่มอบหมายให้คุณ · งานประจำที่ครบกำหนด · ออเดอร์ที่ต้องส่ง</p>
        </div>
        <div className="hero-actions">
          <Link href="/checklist" className="primary-action">เปิด Checklist</Link>
          {user.role === "admin" ? <Link href="/admin" className="btn-soft">หน้ารวมงานจัดการ</Link> : null}
          {kpiV2Visible(user.role) ? <Link href="/my-kpi" className="btn-soft">คะแนน KPI + QR ของฉัน</Link> : null}
          {kpiV2Visible(user.role) ? <Link href="/work-guide" className="btn-soft">คู่มืองานของฉัน</Link> : null}
          {kpiV2Visible(user.role) ? <Link href="/teach-log" className="btn-soft">บันทึกสอนเกม</Link> : null}
          <Link href="/leave-request" className="btn-soft">ขอวันหยุด</Link>
          <Link href="/townhall" className="btn-soft">สไลด์ Townhall</Link>
          <Link href="/meeting-notes" className="btn-soft">บันทึกการประชุม</Link>
        </div>
      </section>

      {kpiV2Visible(user.role) ? <Suspense fallback={<Placeholder size="sales" />}><SalesProgress compact /></Suspense> : null}

      <Suspense fallback={<Placeholder size="notices" />}>
        <StaffDocsBanner email={user.email} />
        <FlowerReminderBanner email={user.email} />
        <MeetingNotesBanner email={user.email} />
        <MistakeLogBanner email={user.email} />
        <ExamBanner email={user.email} />
      </Suspense>

      <HomeBox data={branchPromise} size="supply">
        {(branch) => <SupplyNeedsBanner branch={branch} />}
      </HomeBox>

      <HomeBox data={summaryData} size="summary">
        {([[branch, shift], feed]) => (
          <TodaySummary
            phases={cardStoreWorkflow}
            branch={branch}
            workDate={workDate}
            shift={shift === "s1" || shift === "s2" ? shift : null}
            staffCode={staffCode ?? null}
            assignedRemaining={feed.filter((item) => item.statusClass !== "workflow-status-green").length}
            deliveryRemaining={branch === DELIVERY_BRANCH
              ? deliveryTasksPromise.then((tasks) => tasks.filter((task) => deliveryTaskState(task, workDate) !== "done").length)
              : 0}
          />
        )}
      </HomeBox>

      <Suspense fallback={<Placeholder size="orders" />}>
        <OrdersTodoCard />
      </Suspense>

      <HomeBox data={branchPromise} size="parcels">
        {(branch) => <ParcelOrdersBoard branch={branch} compact canAct={!user.isImpersonating} />}
      </HomeBox>

      {staffCode ? (
        <HomeBox data={branchPromise} size="shift">
          {(branch) => <MyShiftToday staffCode={staffCode} branch={branch} workDate={workDate} />}
        </HomeBox>
      ) : null}

      <section className="section-heading" id="assigned-work">
        <p className="eyebrow">งานที่มอบหมายให้ฉัน</p>
        <h3>แยกตามประเภทงาน</h3>
      </section>

      {staffCode || employeeCode ? (
        <>
          <article className="task-section">
            <div className="task-section-head">
              <div>
                <p className="eyebrow">รายวัน</p>
                <h3>งานกิจกรรม · งานที่มอบหมาย / ส่งต่อมาให้</h3>
              </div>
            </div>
            <HomeBox data={dailyData} size="daily">
              {([branch, records, feed]) => (
                <AssignedDailyList
                  records={records.filter((record) => Boolean(employeeCode &&
                    (record.employeeName === employeeCode || record.employeeName === teamRecordName(branch))))}
                  feed={feed}
                  weeklyEventIds={branch === "bangkae" ? weeklyEventsActiveOn(workDate).map((event) => event.id) : []}
                  workDate={workDate}
                />
              )}
            </HomeBox>
          </article>

          {staffCode ? (
            <article className="task-section" id="today-tasks">
              <div className="task-section-head">
                <div>
                  <p className="eyebrow">งานประจำ / เป็นรอบ</p>
                  <h3>งานประจำที่ครบกำหนดวันนี้</h3>
                </div>
                <Link className="status-pill" href="/tasks">ดูงานประจำทั้งหมด</Link>
              </div>
              <HomeBox data={shiftData} size="tasks">
                {([branch, shift]) => (
                  <TodayTaskList
                    branch={branch}
                    date={workDate}
                    shift={shift === "s1" || shift === "s2" ? shift : null}
                    staffCode={staffCode}
                    readOnly={user.isImpersonating}
                  />
                )}
              </HomeBox>
            </article>
          ) : null}

          {staffCode ? (
            <article className="task-section">
              <div className="task-section-head">
                <div>
                  <p className="eyebrow">แจ้งเตือนงาน</p>
                  <h3>งานที่มอบหมาย ที่ยังไม่ได้ส่ง</h3>
                </div>
                <Link className="status-pill" href="/my-tasks/file">แฟ้มงาน</Link>
              </div>
              <HomeBox data={branchPromise} size="inbox">
                {(branch) => <TaskInbox branch={branch} staffCode={staffCode} today={workDate} readOnly={user.isImpersonating} />}
              </HomeBox>
            </article>
          ) : null}
        </>
      ) : (
        // บัญชีที่ไม่ได้ผูกรหัสพนักงานไม่มีงานของตัวเอง — ส่งไปหน้าที่คุมงานทุกคนแทน
        <p className="assign-work__empty">
          บัญชีนี้ยังไม่ผูกกับรหัสพนักงาน — ดูงานของทุกคนได้ที่{" "}
          <Link href="/admin/projects">มอบหมายงานเดี่ยว/กลุ่ม</Link>
        </p>
      )}

      <HomeBox data={branchPromise} size="delivery">
        {(branch) => branch === DELIVERY_BRANCH ? (
          <>
            <div id="delivery" />
            <HomeBox data={Promise.all([deliveryTasksPromise, shiftPromise])} size="delivery">
              {([tasks, shift]) => (
                <DeliveryOrdersBoard branch={branch} initialTasks={tasks} initialToday={workDate}
                  initialShift={shift} canAct={!user.isImpersonating} />
              )}
            </HomeBox>
          </>
        ) : null}
      </HomeBox>
    </main>
  );
}

type BoxSize = "sales" | "notices" | "supply" | "summary" | "orders" | "parcels" | "shift" | "daily" | "tasks" | "inbox" | "delivery";

function Placeholder({ size }: { size: BoxSize }) {
  return <span aria-hidden="true" className={`sop-skeleton sop-skeleton--block home-loading-${size}`} />;
}

type BoxProps<T> = { data: Promise<T>; children: (data: T) => ReactNode };

// Resolve on the server inside each boundary, keeping the client components' own refresh behavior.
function HomeBox<T>({ size, ...props }: BoxProps<T> & { size: BoxSize }) {
  return (
    <Suspense fallback={<Placeholder size={size} />}>
      <ResolvedBox {...props} />
    </Suspense>
  );
}

async function ResolvedBox<T>({ data, children }: BoxProps<T>) {
  return children(await data);
}
