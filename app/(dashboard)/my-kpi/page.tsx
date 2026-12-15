import { loadLeaveData } from "../../../lib/leave-entitlement-server.ts";
import { LeaveSummary } from "../../../components/LeaveSummary.tsx";
import { SKILL_PART_ENABLED } from "../../../lib/kpi-v2-person-numbers.ts";
import { kpiV2Visible } from "../../../lib/launch-gate.ts";
import { notFound } from "next/navigation";
import Link from "next/link";
import { listStaff } from "../../../lib/staff-store.ts";
import { referralCount } from "../../../lib/referral-count-server.ts";
import { ReferralQr } from "../../../components/ReferralQr.tsx";
import { requireUser } from "../../../lib/auth.ts";
import { employeeCodeForEmail } from "../../../lib/employee-directory.ts";
import { formatWorkDate } from "../../../lib/workflow-records.ts";
import { isPeriod } from "../../../lib/peer-review.ts";
import { monthlyKpiV2 } from "../../../lib/kpi-v2-data.ts";
import { loadTodaySalesGoal } from "../../../lib/kpi-v2-person-server.ts";
import { groupLabels, missingLabels } from "../../../lib/kpi-v2-score.ts";
import { fetchMistakes } from "../../../lib/kpi-v2-store.ts";
import { staffBaseScoreBreakdown } from "../../../lib/staff-base-score.ts";
import { currentReviewPeriod, getPerformanceScoreRows } from "../../../lib/performance-score-data.ts";
import { fetchChecklistKpiInput } from "../../../lib/checklist-kpi.ts";
import { fetchAttendanceSource } from "../../../lib/planner-kpi.ts";
import { fetchPerformanceDailyStore } from "../../../lib/performance-daily-store.ts";
import { workBranchFor } from "../../../lib/delivery-tasks-server.ts";
import { StaffScoreCard } from "../../../components/StaffScoreCard.tsx";
import type { EmployeePerformanceScore } from "../../../lib/performance-score.ts";

function thaiAttendanceDetail(reason: string, detail: string) {
  if (!reason.startsWith("late_")) return detail;
  const date = detail.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
  const minutes = detail.match(/late (\d+) minutes/i)?.[1];
  if (reason === "late_within_10_minutes") return `มาสาย ${minutes || ""} นาที${date ? ` · ${date}` : ""}`;
  if (reason === "late_over_10_minutes") return `มาสายเกิน 10 นาที${minutes ? ` (${minutes} นาที)` : ""}${date ? ` · ${date}` : ""}`;
  return `ไม่ลงเวลา หรือมาสายเกิน 30 นาที${date ? ` · ${date}` : ""}`;
}

export const dynamic = "force-dynamic";
export default async function MyKpi({ searchParams }: { searchParams?: Promise<{ period?: string }> }) {
  const user = await requireUser(); if (!kpiV2Visible(user.role)) notFound();
  const staff = (await listStaff()).find(person => person.email === user.email.toLowerCase());
  const leaveYear = Number(formatWorkDate().slice(0, 4));
  const leave = staff?.code ? await loadLeaveData(leaveYear, [staff], formatWorkDate()).then(x => x.rows[0]).catch(() => null) : null;
  const referral = staff?.code ? await referralCount(staff.code).catch(() => null) : null;
  const params = await searchParams;
  const period = isPeriod(params?.period) ? params.period : formatWorkDate().slice(0, 7);
  const code = employeeCodeForEmail(user.email);
  const rows = code ? await monthlyKpiV2(period) : [];
  const row = rows.find(r => r.person.code === code);
  const mistakes = code ? await fetchMistakes(code).catch(() => []) : [];
  const baseScore = code ? staffBaseScoreBreakdown(mistakes, code, period) : null;
  const workDate = formatWorkDate();
  let legacyScore: EmployeePerformanceScore | null = null;
  if (code && period === workDate.slice(0, 7)) {
    const performancePeriod = currentReviewPeriod();
    const branch = await workBranchFor(code, workDate);
    const [dailyStore, attendance, checklist] = await Promise.all([
      fetchPerformanceDailyStore(),
      fetchAttendanceSource(branch),
      fetchChecklistKpiInput(branch, performancePeriod.startDate, performancePeriod.endDate)
    ]);
    legacyScore = getPerformanceScoreRows(performancePeriod.id, dailyStore, attendance, checklist.submittedDays, checklist.lateSubmissions)
      .find(item => item.employeeName === code) || null;
  }
  const safeLegacyScore = legacyScore ? {
    ...legacyScore,
    deductions: legacyScore.deductions.map(deduction => ({
      ...deduction,
      detail: thaiAttendanceDetail(deduction.reason, deduction.detail || deduction.reason)
    }))
  } : null;
  const today = code ? await loadTodaySalesGoal(code, formatWorkDate()).catch(() => null) : null;
  return <main className="page skill-review peer-review">
    <Link href="/my-view" className="back-link">← กลับหน้างานของฉัน</Link>
    <section className="board-hero"><div><p className="eyebrow">KPI รายเดือน</p><h2>คะแนนของฉัน</h2><p>คะแนนที่ยังไม่มีข้อมูลจะไม่นำมาคิดในคะแนนรวม</p></div>
      <form className="owner-ops__date"><label>เดือน<input type="month" name="period" defaultValue={period} /></label><button type="submit">ดู</button></form></section>
    {leave ? <LeaveSummary year={leaveYear} {...leave} startDate={staff?.startDate} /> : <p>ยังโหลดข้อมูลวันลาไม่ได้</p>}
    <section className="owner-ops__panel"><Link href="/leave-request">ขอวันหยุด (ล่วงหน้าอย่างน้อย 1 เดือน) →</Link></section>
    {staff?.code ? <ReferralQr code={staff.code} name={staff.name} count={referral} /> : <section className="owner-ops__panel"><p>ยังไม่มีรหัสพนักงาน ติดต่อแอดมิน</p></section>}
    <section className="owner-ops__panel"><Link href="/work-guide">อ่านงานพื้นฐานและสกิลทั้งหมด →</Link></section>
    {today && <section className="owner-ops__panel"><h3>เป้าวันนี้</h3>
      <p>เป้ายอดขายสินค้า {today.target === undefined ? "ยังไม่มีข้อมูล" : `${today.target.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`} · ขายแล้ว {today.sales === undefined ? "ยังไม่มีข้อมูล" : `${today.sales.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`}</p>
      <p>ชวนลูกค้ามาอีเวนต์ 1 คน และแสดงหน้าดอกไม้ทุกบิล</p></section>}
    {row ? <section className="owner-ops__panel"><h3>{row.name} · {row.trial ? "ทดลอง" : "ผลคะแนน"}</h3>
      <ul className="peer-review__mine">{row.groups.filter(g => g.weight > 0).map(g => <li key={g.group}><span>{groupLabels[g.group]} ({g.weight}%)</span><strong>{g.score === null ? "ไม่มีข้อมูล" : g.score.toFixed(1)}</strong></li>)}</ul>
      {SKILL_PART_ENABLED && row.person.numbers?.skill && <p>สกิลถึงระดับตามตำแหน่ง {row.person.numbers.skill.met} จาก {row.person.numbers.skill.required}</p>}
      <p>คะแนนรวม {row.total === null ? "ไม่มีข้อมูล" : row.total.toFixed(1)} · {row.trial && row.band === "เตือน" ? "ทดลอง" : row.band || "ไม่มีข้อมูล"}{row.trial ? " · ทดลอง ไม่นับเตือน" : ""}</p>
      {!row.incentiveEligible && <p>งานพื้นฐานต่ำกว่า 90 ไม่มีสิทธิ์ incentive</p>}
      {row.capped && <p>ติดเพดาน: ร้านยังไม่ถึง 90% ของเป้า</p>}
      {row.missing.length > 0 && <p>ยังไม่มีข้อมูล: {row.missing.map(part => missingLabels[part]).join(", ")}</p>}
      <Link href="/mistakes">ดูบันทึกความผิดและโต้แย้ง</Link></section> : <p>ยังไม่พบข้อมูลพนักงานสำหรับบัญชีนี้</p>}
    {baseScore && <section className="staff-score staff-base-score" aria-label="คะแนนพื้นฐานของฉัน">
      <div className="staff-score-head"><div><p className="eyebrow">คะแนนพื้นฐาน</p><h3>คะแนนพื้นฐานของฉัน</h3></div></div>
      <div className="staff-score-categories">
        {baseScore.groups.map(group => <span key={group.group}>{group.group === "1.1" ? "1.1 งานหน้าร้าน" : "2.1 Stock/คลัง"}<strong>{group.intentional ? `0/100 · จงใจ: กลุ่มนี้เหลือ 0 · ${group.records} รายการ` : `${group.score}/100 · หัก ${group.deducted} · ${group.records} รายการ`}</strong></span>)}
      </div>
      <div className="staff-score-deductions"><p className="eyebrow">ประวัติรายการหักคะแนน · {period}</p>
        {baseScore.history.length ? <ul>{baseScore.history.map(item => <li key={item.id}>
          <span className="staff-deduction-cat">{item.taskCode} {item.taskName}</span>
          <span className="staff-deduction-detail">{item.date} · {item.level} · {item.firstUnintentional ? "ไม่หักคะแนน (สอนงาน)" : item.points === null ? "กลุ่มนี้เหลือ 0" : item.status === "voided" ? "ยกเลิกแล้ว · ไม่หักคะแนน" : `หัก ${item.points} คะแนน`} · {item.status === "voided" ? "ยกเลิก" : item.status === "appealed" ? "กำลังโต้แย้ง" : item.status === "decided" ? "ตัดสินแล้ว" : "บันทึกแล้ว"}</span>
          <Link className="staff-base-score-link" href="/mistakes">ดู/โต้แย้ง</Link>
        </li>)}</ul> : <p className="staff-score-clear">ไม่มีรายการหักคะแนนในเดือนนี้</p>}
      </div>
      <p className="staff-base-score-note">คะแนนพื้นฐานคำนวณจากงานหน้าร้านและ Stock/คลัง · ไม่รวมคะแนนเข้างานและผลงานเดิม</p>
    </section>}
    {safeLegacyScore && <StaffScoreCard row={safeLegacyScore} periodLabel={currentReviewPeriod().label} />}
  </main>;
}
