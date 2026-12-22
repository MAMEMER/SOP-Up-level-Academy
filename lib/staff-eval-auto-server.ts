import "server-only";
import { hasAdminCredentials } from "./firebase-admin.ts";
import { fetchPerformanceDailyStore } from "./performance-daily-store.ts";
import { fetchAttendanceSource } from "./planner-kpi.ts";
import { fetchChecklistKpiInput } from "./checklist-kpi.ts";
import { getPerformanceScoreRowsForRange } from "./performance-score-data.ts";
import { fetchAllWorkProjects } from "./work-projects-server-store.ts";
import { getFlowerMonth } from "./flower-target-server.ts";
import { OUTCOME_LABEL } from "./project-review.ts";
import { autoSystemAnswers, type AutoSystemAnswers } from "./staff-eval-auto.ts";
import type { ProjectReviewEntry } from "./work-projects.ts";

const STOCK_BAD: Record<string, string> = { not_counted: "ไม่ได้นับ", real_loss: "ส่วนต่างหาสาเหตุไม่ได้", fraud_review: "ส่วนต่างรอตรวจสอบ" };

/** เดือนที่ยังไม่จบนับถึงเมื่อวาน — วันนี้ยังส่งเช็คลิสต์ / ลงเวลาไม่ครบ นับไปจะกลายเป็น "ขาด" ทั้งที่ยังไม่หมดวัน */
function monthRange(round: string) {
  const [year, month] = round.split("-").map(Number);
  const last = `${round}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;
  const yesterday = new Date(Date.now() + 7 * 3600000 - 86400000).toISOString().slice(0, 10);
  return { startDate: `${round}-01`, endDate: yesterday < last ? yesterday : last };
}

/** รายการเข้างานของระบบ KPI เป็นอังกฤษ ("UP-003 late 8 minutes on 2026-12-03") → ไทยสั้นๆ */
function thaiLate(reason: string, detail: string) {
  const date = detail.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
  const minutes = detail.match(/late (\d+) minutes/i)?.[1];
  const when = date ? `${Number(date.slice(8))}/${Number(date.slice(5, 7))}` : "";
  if (reason === "late_over_30_minutes_or_missing_clock_in") return `${when} ไม่ลงเวลา หรือสายเกิน 30 นาที`.trim();
  return `${when} สาย${minutes ? ` ${minutes} นาที` : ""}`.trim();
}

/**
 * ตัวเลขส่วน ก ของพนักงาน 1 คนใน 1 เดือน นับจากข้อมูลจริงในระบบ (เข้างาน เช็คลิสต์ สต็อก งานมอบหมาย เสียงลูกค้า).
 * คืน null เมื่ออ่านข้อมูลไม่ได้ — หน้าแบบประเมินจะให้กดเองเหมือนเดิม ไม่เดาคะแนน.
 */
export async function loadAutoSystem(staffCode: string, round: string): Promise<AutoSystemAnswers | null> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(round) || !hasAdminCredentials()) return null;
  const { startDate, endDate } = monthRange(round);
  if (endDate < startDate) return autoSystemAnswers({ hasShift: false, attendance: [], checklist: { submittedTopics: 0, submittedDays: 0, lateTopics: 0, missingDays: 0, lines: [] }, stock: { total: 0, bad: [] }, work: { total: 0, late: [] }, service: { complaints: [], praise: null } });
  const inMonth = (date: string | undefined) => Boolean(date) && date! >= startDate && date! <= endDate;
  try {
    const [dailyStore, attendance, checklist, projects, flowers] = await Promise.all([
      fetchPerformanceDailyStore(),
      fetchAttendanceSource(),
      fetchChecklistKpiInput("", startDate, endDate),
      fetchAllWorkProjects(),
      getFlowerMonth(round).catch(() => null)
    ]);
    const row = getPerformanceScoreRowsForRange({ id: "custom", label: round, startDate, endDate }, dailyStore, attendance, checklist.submittedDays, checklist.lateSubmissions)
      .find((item) => item.employeeName === staffCode);

    const checklistDeductions = row?.categories.checklist.deductions || [];
    const missing = checklistDeductions.filter((d) => d.reason === "missing_day");

    const stockRecords = dailyStore.stockCheckRecords.filter((r) => r.employeeName === staffCode && inMonth(r.workDate));
    const stockBad = stockRecords.filter((r) => r.slowCount || r.result in STOCK_BAD)
      .map((r) => `${r.workDate} ${r.category} · ${STOCK_BAD[r.result] || "นับช้า"}`);

    // งานมอบหมาย: ผลตรวจล่าสุดของแต่ละงานที่กำหนดส่งอยู่ในเดือนนี้
    const latest = new Map<string, { title: string; review: ProjectReviewEntry }>();
    for (const project of projects) {
      for (const review of project.reviews || []) {
        if (review.assignee !== staffCode || !inMonth(review.dueDate)) continue;
        const cur = latest.get(project.id);
        if (!cur || review.confirmedAt > cur.review.confirmedAt) latest.set(project.id, { title: project.title, review });
      }
    }
    const workLate = [...latest.values()]
      .filter(({ review }) => review.outcome === "late" || review.outcome === "needs_fix" || review.daysLate > 0)
      .map(({ title, review }) => `${title} · ${OUTCOME_LABEL[review.outcome]}${review.daysLate ? ` ช้า ${review.daysLate} วัน` : ""}`);

    const complaints = dailyStore.serviceRecords
      .filter((r) => r.employeeName === staffCode && inMonth(r.workDate))
      .map((r) => ({ severe: r.severity !== "fixed_immediately", count: r.count, note: `${r.workDate} ${r.note}`.trim() }));
    const flowerRow = flowers?.leaderboard.find((r) => r.staffCode === staffCode);

    return autoSystemAnswers({
      hasShift: Boolean(row?.hasData),
      attendance: (row?.categories.attendance.deductions || [])
        .filter((d) => d.reason.startsWith("late_"))
        .map((d) => ({ detail: thaiLate(d.reason, d.detail || ""), count: d.count })),
      checklist: {
        submittedTopics: checklist.submittedTopics[staffCode] || 0,
        submittedDays: checklist.submittedDays.filter((d) => d.employeeName === staffCode).length,
        lateTopics: checklist.lateSubmissions.filter((d) => d.employeeName === staffCode).length,
        missingDays: missing.reduce((sum, d) => sum + (d.count ?? 1), 0),
        lines: missing.map((d) => d.detail)
      },
      stock: { total: stockRecords.length, bad: stockBad },
      work: { total: latest.size, late: workLate },
      service: { complaints, praise: flowers ? Boolean(flowerRow && flowerRow.netPetals > 0) : null }
    });
  } catch {
    return null;
  }
}
