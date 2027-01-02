// งานแบบ "โปรเจกต์" — งานที่กินเวลาหลายวัน ไม่ใช่งานวันเดียวเหมือน work_assignments.
//
// เจ้าของสั่งงานเป็นช่วงเวลา: ตั้งแต่วันที่ … ถึงวันที่ … รวมกี่วัน ใครทำบ้าง แล้วคนทำ "ส่งงานเป็น
// progress ของแต่ละวัน" แทนการส่งครั้งเดียวจบ — เพิ่ม progress ตอนไหนก็ได้ (เผื่อทำนอกเวลา) แต่
// อย่างน้อยวันละครั้งเพื่อย้ำให้ทำสม่ำเสมอ. ระบบคิดให้ว่าตอนนี้กี่ % แล้ว ควรถึงกี่ % ตามเวลาที่
// ผ่านไป และเหลือวันละกี่ % ถึงจะทัน. เจ้าของยืด/ลดวัน หรือเพิ่มคนช่วยได้ตลอด.
//
// ไฟล์นี้เป็น pure logic ล้วน (คำนวณ + ตรวจความถูกต้อง) — ไม่แตะ network ให้ test ได้ตรงๆ.
// เอกสารจริงอยู่ใน Firestore `sop_work_projects` เขียนผ่าน /api/work-projects เท่านั้น.

import type { ItemAnswer } from "./checklist-overrides.ts";
// type-only: ตัว logic ของการส่งต่ออยู่ใน project-handover.ts ซึ่ง import runtime helper จากไฟล์นี้
import type { ProjectHandover } from "./project-handover.ts";
import { timingStateAt, type WorkTiming } from "./work-spec.ts";

export const WORK_PROJECTS_COLLECTION = "sop_work_projects";

export type ProjectStatus = "active" | "done" | "cancelled";

/** หนึ่งครั้งที่คนทำมาอัปเดตความคืบหน้า */
export type ProjectProgress = {
  id: string;
  /** วันทำงาน (YYYY-MM-DD) ที่ progress นี้นับเป็นของวันนั้น */
  date: string;
  /** เวลาจริงที่กดส่ง */
  at: string;
  /** staff code ของคนที่อัปเดต */
  by: string;
  /** ความคืบหน้ารวมของโปรเจกต์ ณ ตอนนั้น (0–100) */
  percent: number;
  /** วันนี้ทำอะไรไปบ้าง */
  note: string;
  images?: string[];
  link?: string;
  /** งานนับเป็นเนื้องาน (trackMode "amount") — ทำเพิ่มไปเท่าไรในอัปเดตนี้ */
  amount?: number;
};

/**
 * นับความคืบหน้าแบบไหน — เจ้าของเลือกตอนสั่งงาน (ดู lib/task-inbox.ts):
 *  - done     = มีแค่เสร็จ/ไม่เสร็จ (เช่น ติดลูกโป่ง 1 วัน) ไม่มีความคืบหน้าระหว่างทาง
 *  - workdays = ให้เวลา N วันทำงาน นับเฉพาะวันที่เข้ากะ · ส่งงานรายวันแค่บอกว่าทำไปเท่าไร
 *  - amount   = นับเป็นเนื้องาน มีเป้า (เช่น นับการ์ด 3,000 ใบ) ส่งรายวันว่าทำเพิ่มไปเท่าไร
 *  - percent  = แบบเดิม ลงเป็น % (งานเก่าที่ไม่ได้ตั้งไว้)
 */
export type TrackMode = "done" | "workdays" | "amount" | "percent";

/** ส่งงานว่า "เสร็จสมบูรณ์แล้ว" พร้อมหลักฐาน — ส่งแล้วงานหายจากหน้าแจ้งเตือน รอเจ้าของตรวจ */
export type TaskSubmission = {
  id: string;
  by: string;
  at: string;
  /** วันทำงาน YYYY-MM-DD ที่ส่ง */
  date: string;
  note: string;
  images: string[];
  link?: string;
};

/** ประวัติการปรับของเจ้าของ (ยืด/ลดวัน เพิ่ม/ลดคน) — ให้ย้อนดูได้ว่าทำไมแผนเปลี่ยน */
export type ProjectHistoryEntry = {
  at: string;
  by: string;
  action: "created" | "dates" | "assignees" | "status" | "detail" | "review" | "handover";
  detail: string;
};

/**
 * ผลตรวจงานรายคน (KPI งานที่มอบหมาย). แต่ละคนที่มีชื่อในงานได้คะแนนแยกกัน — ดูสเปกเต็มใน
 * lib/project-review.ts. บันทึกลง Firestore เป็น ledger (ต่อท้ายเรื่อยๆ) เพื่อย้อนตรวจได้ว่า
 * ใครหัก/คืนคะแนนตอนไหน เพราะอะไร. คะแนนจะนับก็ต่อเมื่อแอดมิน/เจ้าของร้านกดยืนยันผลตรวจแล้วเท่านั้น.
 */
export type ProjectReviewOutcome = "early_pass" | "ontime_pass" | "needs_fix" | "fixed_pass" | "late";

export type ProjectReviewEntry = {
  id: string;
  /** staff code ของคนที่ถูกตรวจ */
  assignee: string;
  outcome: ProjectReviewOutcome;
  /** กำหนดส่งที่ยึดตอนตรวจครั้งนี้ (เดิม หรือ กำหนดใหม่กรณีตีกลับ) — YYYY-MM-DD */
  dueDate: string;
  /** กำหนดส่งแก้ไข (ตั้งตอนสั่งให้แก้) — YYYY-MM-DD */
  revisedDue?: string;
  /** วันที่ส่งงานจริงที่ใช้คิดคะแนน — YYYY-MM-DD */
  submittedDate?: string;
  /** จำนวนวันที่ล่าช้า (0 ถ้าไม่ช้า) */
  daysLate: number;
  /** คะแนนของรายการนี้ (signed) — + เพิ่ม/คืน · − หัก */
  points: number;
  note?: string;
  /** รูปที่เจ้าของแนบตอนตรวจ — ให้น้องเห็นว่าตรงไหนยังไม่เรียบร้อย */
  images?: string[];
  /** เจ้าของปรับคะแนนเองจากค่าที่ระบบแนะนำ */
  manual?: boolean;
  /** อีเมลผู้กดยืนยันผลตรวจ */
  confirmedBy: string;
  confirmedByName?: string;
  confirmedAt: string;
};

/**
 * งานที่มอบหมาย: **เดี่ยว** = คนเดียวรับผิดชอบและต้องส่งเอง · **กลุ่ม** = หลายคนช่วยกัน
 * ใครส่งก็นับ. ไม่ได้ตั้งไว้ = ดูจากจำนวนคน (คนเดียว = เดี่ยว)
 */
import type { WorkTarget } from "./work-targets.ts";

export type ProjectMode = "single" | "group";

/** ทำซ้ำกี่รอบ — ว่าง/ไม่มี = งานครั้งเดียว (เหมือนเดิมทุกประการ) */
export type RecurrenceFrequency = "weekly" | "monthly";

export type ProjectRecurrence = {
  frequency: RecurrenceFrequency;
  /** ปิดไว้ชั่วคราว = ไม่ออกรอบใหม่อีก แต่รอบที่ค้างอยู่ยังอยู่เหมือนเดิม */
  active: boolean;
};

export const RECURRENCE_LABEL: Record<RecurrenceFrequency, string> = {
  weekly: "ทุกสัปดาห์",
  monthly: "ทุกเดือน"
};

export type WorkProject = {
  id: string;
  branch: string;
  title: string;
  detail?: string;
  /** งานเสร็จหน้าตาเป็นยังไง */
  expectedResult?: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD (รวมวันนี้ด้วย) */
  endDate: string;
  /** staff codes ที่รับผิดชอบ */
  assignees: string[];
  status: ProjectStatus;
  /** เดี่ยว / กลุ่ม — ฟิลด์เดียวกับที่ระบบงานประจำใช้ (lib/work-spec.ts WorkOwners.mode) */
  mode?: ProjectMode;
  /** เริ่มส่งได้ตั้งแต่ / ต้องจบไม่เกิน (เวลาในวัน) */
  timing?: WorkTiming;
  /** ส่งงานแบบไหน — ใช้กับงานวันเดียว (หลายวันใช้ progress + รูปอยู่แล้ว) */
  answer?: ItemAnswer;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  progress: ProjectProgress[];
  history?: ProjectHistoryEntry[];
  /** ledger ผลตรวจรายคน (KPI งานที่มอบหมาย) — ดู lib/project-review.ts */
  reviews?: ProjectReviewEntry[];
  /** ผู้รับผิดชอบตอนนี้ (ส่งต่องานแล้วเปลี่ยนตัว) — ไม่มี = คนแรกในรายชื่อ */
  currentOwner?: string;
  /** ผู้รับผิดชอบคนแรก — เก็บไว้ให้ประวัติไม่หายแม้ส่งต่อไปกี่ทอด */
  originalOwner?: string;
  /** ledger การส่งต่องาน (ต่อท้ายอย่างเดียว) — ดู lib/project-handover.ts */
  handovers?: ProjectHandover[];
  /** นับความคืบหน้าแบบไหน — ไม่ได้ตั้ง = งานเก่า (วันเดียว = done, หลายวัน = percent) */
  trackMode?: TrackMode;
  /** trackMode "workdays": ให้เวลากี่วันทำงาน */
  workDays?: number;
  /** trackMode "workdays": วันทำงานที่นับ (คำนวณจากตารางกะ) — วันสุดท้าย = endDate */
  workDayDates?: string[];
  /** trackMode "amount": เป้าหมาย + หน่วย เช่น 3000 "ใบ" */
  targetAmount?: number;
  unit?: string;
  /** งานย่อยของงานใหญ่ (id ของงานแม่) */
  parentId?: string;
  /** ชื่องานแม่ (เก็บไว้ตอนสร้าง — น้องที่ได้งานย่อยอาจไม่ได้อยู่ในงานแม่) */
  parentTitle?: string;
  /** ส่งงานสมบูรณ์ (ต่อท้ายอย่างเดียว) */
  submissions?: TaskSubmission[];
  /** รายชื่อเป้าหมายที่ทีมช่วยกันไล่ทำ (เช่นลูกค้าที่ต้องทัก) — สถานะรายคนอยู่ใน lib/work-targets.ts */
  targets?: WorkTarget[];
  /** ไม่มี = งานครั้งเดียว · มี = เปิดงานรอบถัดไปให้เองตามความถี่นี้เมื่อถึงกำหนด */
  recurrence?: ProjectRecurrence;
  /** งานทุกรอบที่มาจากเทมเพลตเดียวกันถือ streakId เดียวกัน (= id ของรอบแรก) เอาไว้นับว่าค้างมากี่รอบ */
  streakId?: string;
  /** รอบที่เท่าไหร่ของ streak นี้ (1 = รอบแรก) */
  cycleNumber?: number;
};

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  active: "กำลังทำ",
  done: "เสร็จแล้ว",
  cancelled: "ยกเลิก"
};

/** จำนวน progress ที่เก็บต่อโปรเจกต์ (กันเอกสารบวมชน 1MiB ของ Firestore) */
export const MAX_PROJECT_PROGRESS = 400;

// ---- วันที่ ------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** วันที่ห่างกันกี่วัน (b - a) โดยยึดเที่ยงวันเวลาไทยกัน DST/timezone เพี้ยน */
export function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T12:00:00+07:00`).getTime();
  const b = new Date(`${to}T12:00:00+07:00`).getTime();
  return Math.round((b - a) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T12:00:00+07:00`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** วันเริ่มของรอบถัดไป — สัปดาห์ = +7 วัน, เดือน = เดือนถัดไปวันที่เดียวกัน (เกินเดือนสั้นเลื่อนมาวันสุดท้าย) */
export function nextRecurrenceStart(startDate: string, frequency: RecurrenceFrequency): string {
  if (frequency === "weekly") return addDays(startDate, 7);
  const at = new Date(`${startDate}T12:00:00+07:00`);
  const day = at.getUTCDate();
  const year = at.getUTCFullYear();
  const nextMonth = at.getUTCMonth() + 1; // 0-based เดือนถัดไป
  const lastDayNextMonth = new Date(Date.UTC(year, nextMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayNextMonth);
  return new Date(Date.UTC(year, nextMonth, clampedDay, 12)).toISOString().slice(0, 10);
}

/** รอบแรกของ streak นี้ (root) ใช้ id ของรอบแรกเป็น streakId เสมอ */
export function streakIdOf(project: Pick<WorkProject, "id" | "streakId">): string {
  return project.streakId || project.id;
}

/** ค้างอยู่กี่รอบแล้ว (รอบที่ถึงกำหนดแล้วแต่ยังไม่ปิดงาน) — นับรวมรอบนี้ด้วย */
export function stackedCycles(allProjects: WorkProject[], project: Pick<WorkProject, "id" | "streakId">): number {
  const streakId = streakIdOf(project);
  return allProjects.filter((p) => streakIdOf(p) === streakId && p.status !== "done" && p.status !== "cancelled").length;
}

/** รวมกี่วัน — นับรวมวันเริ่มและวันสิ้นสุด (7–13 = 7 วัน) */
export function totalDays(startDate: string, endDate: string): number {
  return Math.max(1, daysBetween(startDate, endDate) + 1);
}

/** วันนี้เป็นวันที่เท่าไหร่ของโปรเจกต์ (1 = วันแรก) — ก่อนเริ่ม = 0, เลยกำหนด = totalDays */
export function dayIndex(project: Pick<WorkProject, "startDate" | "endDate">, today: string): number {
  const total = totalDays(project.startDate, project.endDate);
  const offset = daysBetween(project.startDate, today) + 1;
  return Math.max(0, Math.min(total, offset));
}

/** เหลืออีกกี่วัน (นับวันนี้ด้วย) — เลยกำหนดแล้วเป็น 0 */
export function daysLeft(project: Pick<WorkProject, "endDate">, today: string): number {
  return Math.max(0, daysBetween(today, project.endDate) + 1);
}

export function isOverdue(project: Pick<WorkProject, "endDate">, today: string): boolean {
  return daysBetween(today, project.endDate) < 0;
}

// ---- ความคืบหน้า --------------------------------------------------------------

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** เรียง progress ใหม่สุดขึ้นก่อน (วันเดียวกันดูเวลาที่กด) */
export function sortProgressNewestFirst(progress: ProjectProgress[]): ProjectProgress[] {
  return [...progress].sort((a, b) => (b.date === a.date ? b.at.localeCompare(a.at) : b.date.localeCompare(a.date)));
}

/** % ล่าสุดที่คนทำรายงานไว้ (ไม่มีเลย = 0) */
export function currentPercent(project: Pick<WorkProject, "progress" | "status">): number {
  if (project.status === "done") return 100;
  const latest = sortProgressNewestFirst(project.progress || [])[0];
  return latest ? clampPercent(latest.percent) : 0;
}

/** ควรจะถึงกี่ % แล้วถ้าเดินตามแผน (วันที่ผ่านไป ÷ วันทั้งหมด) */
export function expectedPercent(project: Pick<WorkProject, "startDate" | "endDate">, today: string): number {
  return clampPercent((dayIndex(project, today) / totalDays(project.startDate, project.endDate)) * 100);
}

export type ProjectPace = "not_started" | "ahead" | "on_track" | "behind" | "overdue" | "done";

export const PACE_LABEL: Record<ProjectPace, string> = {
  not_started: "ยังไม่ถึงวันเริ่ม",
  ahead: "เร็วกว่าแผน",
  on_track: "ตามแผน",
  behind: "ช้ากว่าแผน",
  overdue: "เลยกำหนดแล้ว",
  done: "เสร็จแล้ว"
};

/** สีป้ายสถานะ — ใช้ class เดียวกับ workflow status ทั้งเว็บ */
export const PACE_CLASS: Record<ProjectPace, string> = {
  not_started: "workflow-status-white",
  ahead: "workflow-status-green",
  on_track: "workflow-status-green",
  behind: "workflow-status-orange",
  overdue: "workflow-status-red",
  done: "workflow-status-green"
};

/** ช้าหรือเร็วกว่าแผนกี่ % ถึงจะเรียกว่า "ตามแผน" */
const PACE_TOLERANCE = 5;

export function paceOf(project: WorkProject, today: string): ProjectPace {
  if (project.status === "done") return "done";
  const percent = currentPercent(project);
  if (percent >= 100) return "done";
  if (daysBetween(project.startDate, today) < 0) return "not_started";
  if (isOverdue(project, today)) return "overdue";
  const gap = percent - expectedPercent(project, today);
  if (gap > PACE_TOLERANCE) return "ahead";
  if (gap < -PACE_TOLERANCE) return "behind";
  return "on_track";
}

/** ต้องทำวันละกี่ % ถึงจะเสร็จทัน (เหลือ 0 วัน = ต้องเก็บให้จบทั้งก้อน) */
export function dailyTargetPercent(project: WorkProject, today: string): number {
  const remaining = Math.max(0, 100 - currentPercent(project));
  const left = daysLeft(project, today);
  if (remaining === 0) return 0;
  if (left <= 0) return remaining;
  return Math.ceil(remaining / left);
}

/** เดี่ยวหรือกลุ่ม — ไม่ได้ตั้งไว้ก็ดูจากจำนวนคนที่รับผิดชอบ */
export function projectMode(project: Pick<WorkProject, "mode" | "assignees">): ProjectMode {
  if (project.mode) return project.mode;
  return project.assignees.length > 1 ? "group" : "single";
}

export const MODE_LABEL: Record<ProjectMode, string> = { single: "งานเดี่ยว", group: "งานกลุ่ม" };

/** งานวันเดียว = สั่งวันนั้นวันเดียว ไม่ต้องรายงาน progress รายวัน ส่งครั้งเดียวจบ */
export function isSingleDay(project: Pick<WorkProject, "startDate" | "endDate">): boolean {
  return totalDays(project.startDate, project.endDate) === 1;
}

/** ตอนนี้ส่งงานได้ไหมตามเวลาที่เจ้าของตั้งไว้ */
export function submitWindowState(project: Pick<WorkProject, "timing">, nowHhMm: string) {
  return timingStateAt(project.timing || {}, nowHhMm);
}

export function progressOnDate(project: Pick<WorkProject, "progress">, date: string): ProjectProgress[] {
  return (project.progress || []).filter((entry) => entry.date === date);
}

/** วันนี้มีคนอัปเดตแล้วหรือยัง (ระบุ staffCode = เช็คเฉพาะของคนนั้น) */
export function hasProgressOn(project: Pick<WorkProject, "progress">, date: string, staffCode?: string): boolean {
  return progressOnDate(project, date).some((entry) => !staffCode || entry.by === staffCode);
}

/** ใครอัปเดตในวันนั้นบ้าง (ไม่ซ้ำ เรียงตามที่ลงก่อน-หลัง) */
export function progressAuthorsOn(project: Pick<WorkProject, "progress">, date: string): string[] {
  return Array.from(new Set(progressOnDate(project, date).map((entry) => entry.by)));
}

/** อัปเดตไปกี่ครั้งแล้ว — ทั้งโปรเจกต์ หรือเฉพาะวันที่ระบุ */
export function progressCount(project: Pick<WorkProject, "progress">, date?: string): number {
  return date ? progressOnDate(project, date).length : (project.progress || []).length;
}

/**
 * ทีมต้องลง progress ของวันนี้ไหม — เป้าหมายคือ **วันละอย่างน้อย 1 ครั้ง จากใครก็ได้ในทีม**
 * ไม่ใช่ทุกคนต้องลงของตัวเอง. มีคนลงแล้วถือว่าวันนี้ครบ (คนอื่นจะลงเพิ่มอีกกี่ครั้งก็ได้).
 * ยังเตือนต่อแม้เลยกำหนดแล้ว ตราบใดที่งานยังไม่ปิด — งานที่ค้างคือเรื่องที่ต้องรู้ยิ่งกว่าเดิม.
 */
export function teamNeedsProgressToday(project: WorkProject, today: string): boolean {
  if (project.status !== "active") return false;
  if (daysBetween(project.startDate, today) < 0) return false;
  return !hasProgressOn(project, today);
}

/**
 * คนนี้ต้องส่งงานวันนี้ไหม.
 * - งานกลุ่ม: ใครส่งแล้วก็ถือว่าวันนี้ครบทั้งทีม (เป้าคือวันละ 1 ครั้งจากใครก็ได้)
 * - งานเดี่ยว: เจ้าของงานต้องส่งเอง คนอื่นส่งแทนไม่นับ
 */
export function needsSubmitToday(project: WorkProject, today: string, staffCode: string): boolean {
  if (!project.assignees.includes(staffCode)) return false;
  if (project.status !== "active") return false;
  if (daysBetween(project.startDate, today) < 0) return false;
  if (projectMode(project) === "group") return !hasProgressOn(project, today);
  return !hasProgressOn(project, today, staffCode);
}

/** หนึ่งช่องของไทม์ไลน์รายวัน — ให้เห็นว่าวันไหนทำ วันไหนเงียบ */
export type ProjectDay = {
  date: string;
  /** วันที่เท่าไหร่ของโปรเจกต์ (1 = วันแรก) */
  index: number;
  entries: ProjectProgress[];
  /** % ที่รายงานไว้ล่าสุด ณ สิ้นวันนั้น */
  percent: number;
  isToday: boolean;
  isFuture: boolean;
  /** วันที่ผ่านไปแล้วแต่ไม่มีใครอัปเดตเลย */
  missed: boolean;
};

/** ไทม์ไลน์ทุกวันของโปรเจกต์ (จำกัดที่ 400 วันกันหลุด) */
export function projectDays(project: WorkProject, today: string): ProjectDay[] {
  const total = Math.min(totalDays(project.startDate, project.endDate), 400);
  const out: ProjectDay[] = [];
  let percent = 0;
  for (let index = 0; index < total; index += 1) {
    const date = addDays(project.startDate, index);
    const entries = sortProgressNewestFirst(progressOnDate(project, date)).reverse();
    if (entries.length) percent = clampPercent(entries[entries.length - 1].percent);
    const diff = daysBetween(today, date);
    out.push({
      date,
      index: index + 1,
      entries,
      percent,
      isToday: diff === 0,
      isFuture: diff > 0,
      missed: diff < 0 && entries.length === 0
    });
  }
  return out;
}

// ---- ตรวจความถูกต้องก่อนเขียน --------------------------------------------------

export type ProjectDraft = {
  title: string;
  detail?: string;
  expectedResult?: string;
  startDate: string;
  endDate: string;
  assignees: string[];
};

/** ข้อความ error ภาษาไทย หรือ null เมื่อผ่าน — ใช้ทั้งฝั่ง client และ server */
export function validateProjectDraft(draft: Partial<ProjectDraft>): string | null {
  if (!draft.title || !draft.title.trim()) return "ต้องใส่ชื่องาน";
  if (!isIsoDate(draft.startDate) || !isIsoDate(draft.endDate)) return "ต้องเลือกวันเริ่มและวันสิ้นสุด";
  if (daysBetween(draft.startDate, draft.endDate) < 0) return "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม";
  if (!draft.assignees || draft.assignees.length === 0) return "ต้องเลือกผู้รับผิดชอบอย่างน้อย 1 คน";
  return null;
}

export function validateProgressInput(input: { percent: number; note: string }): string | null {
  if (!input.note || !input.note.trim()) return "ต้องเขียนว่าวันนี้ทำอะไรไปบ้าง";
  if (!Number.isFinite(input.percent) || input.percent < 0 || input.percent > 100) return "เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100";
  return null;
}

/** โปรเจกต์ที่คนนี้ต้องเห็น (แอดมินเห็นทุกอัน) */
export function projectsForViewer(
  projects: WorkProject[],
  viewer: { isAdmin: boolean; staffCode: string | null }
): WorkProject[] {
  if (viewer.isAdmin) return projects;
  if (!viewer.staffCode) return [];
  return projects.filter((project) => project.assignees.includes(viewer.staffCode as string));
}

/** เรียงให้เรื่องที่ต้องรีบอยู่บนสุด: กำลังทำก่อน แล้วดูวันสิ้นสุดใกล้สุด */
export function sortProjects(projects: WorkProject[]): WorkProject[] {
  const rank: Record<ProjectStatus, number> = { active: 0, done: 1, cancelled: 2 };
  return [...projects].sort((a, b) => rank[a.status] - rank[b.status] || a.endDate.localeCompare(b.endDate));
}
