// ผลงานรายคน (/admin/staff-record) — รวมทุกคะแนนของพนักงาน 1 คน พร้อมที่มา. ส่วนนี้เป็น logic ล้วน ทดสอบได้.
import { attemptState, examResult, type AttemptState, type ExamAttempt, type ExamPassRules, type ExamResult, type ExamSet } from "./exam-run.ts";
import { deductionFor, isVoided, levelLabel, taskByCode, type MistakeRecord } from "./mistake-log.ts";
import type { ProjectReviewEntry, WorkProject } from "./work-projects.ts";

export type ExamHistoryRow = {
  attemptId: string;
  setId: string;
  title: string;
  /** รอบที่เท่าไรของชุดนี้ (1 = ครั้งแรก) */
  round: number;
  rounds: number;
  /** เวลาที่ส่ง — ยังไม่ส่งใช้เวลาเริ่ม */
  date: string;
  state: AttemptState;
  /** null = ยังทำไม่เสร็จ ยังไม่มีคะแนน */
  result: ExamResult | null;
  href: string;
};

/** ทุกครั้งที่คนนี้ทำข้อสอบออนไลน์ (ทุกชุด ทุกรอบ) ใหม่สุดก่อน */
export function examHistoryRows(sets: ExamSet[], attempts: ExamAttempt[], rules: ExamPassRules, staffCode: string, now: number): ExamHistoryRow[] {
  const setById = new Map(sets.map((set) => [set.id, set]));
  const mine = attempts.filter((a) => a.staffCode === staffCode && setById.has(a.setId));
  const rows: ExamHistoryRow[] = [];
  for (const attempt of mine) {
    const set = setById.get(attempt.setId)!;
    const same = mine.filter((a) => a.setId === set.id).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const state = attemptState(set, attempt, now);
    rows.push({
      attemptId: attempt.id,
      setId: set.id,
      title: set.title,
      round: same.indexOf(attempt) + 1,
      rounds: same.length,
      date: state === "in_progress" ? attempt.startedAt : attempt.submittedAt || attempt.deadlineAt,
      state,
      result: state === "in_progress" ? null : examResult(set, attempt, rules),
      href: `/admin/exam-sets/${encodeURIComponent(set.id)}?staff=${encodeURIComponent(staffCode)}&round=${encodeURIComponent(attempt.id)}`
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export type ExamSummary = { taken: number; graded: number; passed: number; latest: number | null; best: number | null; average: number | null };

/** สรุปจากครั้งที่ตรวจครบแล้วเท่านั้น — ครั้งที่รอตรวจยังไม่มีคะแนนจริง */
export function examSummary(rows: ExamHistoryRow[]): ExamSummary {
  const done = rows.filter((row) => row.state === "graded" && row.result);
  const percents = done.map((row) => row.result!.overall.percent);
  return {
    taken: rows.filter((row) => row.state !== "in_progress").length,
    graded: done.length,
    passed: done.filter((row) => row.result!.passed).length,
    latest: percents.length ? percents[0] : null,
    best: percents.length ? Math.max(...percents) : null,
    average: percents.length ? Math.round((percents.reduce((a, b) => a + b, 0) / percents.length) * 10) / 10 : null
  };
}

export type MistakeRow = {
  id: string;
  date: string;
  taskCode: string;
  taskName: string;
  level: string;
  /** null = จงใจ (กลุ่มนั้นเหลือ 0) */
  points: number | null;
  status: "voided" | "appealed" | "decided" | "recorded";
  note: string;
};

export function mistakeRows(records: MistakeRecord[], staffCode: string): MistakeRow[] {
  const own = records.filter((record) => record.staffCode === staffCode);
  return own
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((record) => ({
      id: record.id,
      date: record.date,
      taskCode: record.taskCode,
      taskName: taskByCode(record.taskCode)?.name || "",
      level: levelLabel(record.level),
      points: deductionFor(record, own),
      status: isVoided(record) ? "voided" : record.decision ? "decided" : record.appeal ? "appealed" : "recorded",
      note: record.note || ""
    }));
}

export type TaskReviewRow = { id: string; projectId: string; title: string; month: string; date: string; outcome: ProjectReviewEntry["outcome"]; points: number; daysLate: number; manual: boolean; by: string; note: string };

/** ผลตรวจงานที่มอบหมายของคนนี้ ทุกงาน ใหม่สุดก่อน */
export function taskReviewRows(projects: WorkProject[], staffCode: string): TaskReviewRow[] {
  const rows: TaskReviewRow[] = [];
  for (const project of projects) {
    for (const review of project.reviews || []) {
      if (review.assignee !== staffCode) continue;
      rows.push({
        id: `${project.id}:${review.id}`,
        projectId: project.id,
        title: project.title,
        month: project.startDate.slice(0, 7),
        date: review.confirmedAt,
        outcome: review.outcome,
        points: review.points,
        daysLate: review.daysLate,
        manual: Boolean(review.manual),
        by: review.confirmedByName || review.confirmedBy,
        note: review.note || ""
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/** เดือนล่าสุด n เดือน (YYYY-MM) ใหม่สุดก่อน */
export function recentPeriods(period: string, count: number): string[] {
  const out: string[] = [];
  let [year, month] = period.split("-").map(Number);
  for (let i = 0; i < count; i++) {
    out.push(`${year}-${String(month).padStart(2, "0")}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return out;
}
