import { skillIndicators, type CareerStage } from "./skill-indicators.ts";
import type { Position } from "./kpi-v2-score.ts";
import { taskMonth, taskState } from "./task-inbox.ts";
import { reviewEntriesFor } from "./project-review.ts";
import type { WorkProject } from "./work-projects.ts";
import { groupResult, groupNames, type SkillGroup, type SkillScores } from "./staff-eval-criteria.ts";
/** Skill levels count toward ด้าน 2 only after the owner approves the advanced skill set (5 skills from the Townhall deck). Until then the part is computed and shown to admins but excluded from the score. */
export const SKILL_PART_ENABLED = false;
/** teach.target = เป้าสอนเกมหลังปรับตามกะเสนาเฟสท์ (0 = ไม่มีโอกาสสอน ไม่นับส่วนนี้); base = เป้าที่เจ้าของตั้ง */
export type TeachNumbers = { count: number; target: number; base: number; senafestShifts?: number; totalShifts?: number };
export type PersonNumbers = { advanced?: number; sales?: number; members?: number; events?: number; skill?: { met: number; required: number }; teach?: TeachNumbers; exam?: ExamNumbers };
/**
 * งานขั้นสูง = สอบปฏิบัติ + งานที่มอบหมาย (แชมป์สั่ง 29 ธ.ค. 69 "ไปก่อน")
 * สอนเกมยังเก็บและแสดงตามเดิม แต่ไม่เข้าคะแนนจนกว่าจะสั่งเปิด
 */
export const TEACH_PART_ENABLED = false;
/** score = เฉลี่ยของสกิลที่สอบแล้ว (คะแนนเฉลี่ยต่อข้อ ÷ 4 × 100) · กลุ่มเกมใช้เกมที่ดีที่สุด · สกิลที่ยังไม่สอบไม่นับ */
export type ExamNumbers = { score: number; groups: { group: SkillGroup; score: number }[]; of: number };
export function practicalExamScore(scores?: SkillScores): ExamNumbers | undefined {
  if (!scores) return undefined;
  const all = Object.keys(groupNames) as SkillGroup[];
  const groups = all.flatMap(group => { const r = groupResult(group, scores); return r.state === "none" ? [] : [{ group, score: Math.min(100, Math.max(0, r.avg / 4 * 100)) }]; });
  if (!groups.length) return undefined;
  return { score: groups.reduce((sum, g) => sum + g.score, 0) / groups.length, groups, of: all.length };
}
export const TEACH_BRANCH = "senafest";
/**
 * สอนเกมเกิดที่เสนาเฟสท์เป็นหลัก คนที่ไม่ได้เข้าสาขานั้นไม่มีโอกาสสอน (แชมป์สั่ง 29 ธ.ค. 69)
 * เป้าที่ตั้ง = เป้าของคนที่เข้าเสนาเฟสท์ทุกกะ เข้าน้อยกว่านั้นลดตามสัดส่วนกะ ปัดเป็นจำนวนเต็ม
 * ไม่มีข้อมูลกะ = ใช้เป้าที่ตั้งตามเดิม
 */
export function teachTargetForShifts(base?: number, senafestShifts?: number, totalShifts?: number): number | undefined {
  if (base === undefined || !Number.isFinite(base) || base <= 0) return undefined;
  if (senafestShifts === undefined || totalShifts === undefined) return base;
  if (totalShifts <= 0 || senafestShifts <= 0) return 0;
  return Math.round(base * Math.min(1, senafestShifts / totalShifts));
}
export type PersonTargets = { teachTarget?: number; assignedOnTimeTarget?: number; memberTarget?: number; eventTarget?: number };
export type PersonNumberInput = { examScores?: SkillScores; teachCount?: number; senafestShifts?: number; totalShifts?: number; productSales?: number; productTarget?: number; members?: number; eventCustomers?: number; targets: PersonTargets; projects: WorkProject[]; position?: Position; skillLevels?: Record<string, { level?: number }> };
function achievement(value?: number, target?: number): number | undefined { if (value === undefined || !Number.isFinite(value) || target === undefined || !Number.isFinite(target) || target <= 0) return undefined; return Math.min(100, Math.max(0, value / target * 100)); }
export function personNumbers(staffCode: string, period: string, input: PersonNumberInput): PersonNumbers {
  const projects = input.projects.filter(p => p.assignees.includes(staffCode) && p.status !== "cancelled" && taskMonth(p) === period);
  const onTime = projects.filter(p => { const review = reviewEntriesFor(p, staffCode).slice(-1)[0]; return taskState(p, staffCode) === "passed" && Boolean(review?.submittedDate && review.dueDate && review.submittedDate <= review.dueDate); }).length;
  const stage: CareerStage = input.position === "temporary" ? "parttime" : input.position === "branch_manager" ? "manager" : "regular";
  const required = skillIndicators.filter(indicator => indicator.group === "hard" && indicator.required[stage] > 0);
  const skill = input.skillLevels === undefined ? undefined : { met: required.filter(indicator => (input.skillLevels?.[indicator.id]?.level || 0) >= indicator.required[stage]).length, required: required.length };
  const teachTarget = teachTargetForShifts(input.targets.teachTarget, input.senafestShifts, input.totalShifts);
  const teach: TeachNumbers | undefined = teachTarget === undefined || input.teachCount === undefined ? undefined : { count: input.teachCount, target: teachTarget, base: input.targets.teachTarget!, ...(input.senafestShifts === undefined || input.totalShifts === undefined ? {} : { senafestShifts: input.senafestShifts, totalShifts: input.totalShifts }) };
  const exam = practicalExamScore(input.examScores);
  const advanced = [exam?.score, SKILL_PART_ENABLED && skill && skill.required ? skill.met / skill.required * 100 : undefined, TEACH_PART_ENABLED ? achievement(input.teachCount, teachTarget) : undefined, projects.length ? achievement(onTime / projects.length * 100, input.targets.assignedOnTimeTarget) : undefined].filter((n): n is number => n !== undefined);
  const sales = achievement(input.productSales, input.productTarget);
  const members = achievement(input.members, input.targets.memberTarget);
  const events = achievement(input.eventCustomers, input.targets.eventTarget);
  return { ...(skill ? { skill } : {}), ...(teach ? { teach } : {}), ...(exam ? { exam } : {}), ...(advanced.length ? { advanced: advanced.reduce((a, b) => a + b, 0) / advanced.length } : {}), ...(sales !== undefined ? { sales } : {}), ...(members !== undefined ? { members } : {}), ...(events !== undefined ? { events } : {}) };
}
