"use client";

import { sharePending } from "./share-pending.ts";

// Client store for งานแบบโปรเจกต์ — ทุกอย่างผ่าน /api/work-projects (Admin SDK,
// session-verified) เหมือน work-assignments-store. ไม่มีการเขียน Firestore ตรงจาก browser.

import type { WorkProject } from "./work-projects.ts";
import type { TargetRecord, TargetStatus } from "./work-targets.ts";

async function getJson<T>(params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/work-projects?${qs}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`work-projects read failed: ${res.status}`);
  return (await res.json()) as T;
}

async function post(body: Record<string, unknown>): Promise<void> {
  const res = await fetch("/api/work-projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const detail = await res
      .json()
      .then((d) => (d as { detail?: string }).detail)
      .catch(() => undefined);
    // ข้อความที่คนอ่านรู้เรื่อง — ฝั่ง route ส่ง detail ภาษาไทยมาให้อยู่แล้วเมื่อกรอกไม่ครบ
    if (detail) throw new Error(detail);
    if (res.status === 403) throw new Error("บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้");
    if (res.status === 503) throw new Error("ระบบบันทึกยังไม่พร้อม ลองใหม่อีกครั้ง");
    throw new Error("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
  }
}

export async function fetchProjectsForBranch(branch: string): Promise<WorkProject[]> {
  const { projects } = await getJson<{ projects: WorkProject[] }>({ action: "projectsForBranch", branch });
  return projects;
}

export const fetchProjectsForStaff = sharePending(async (branch: string, staffCode: string): Promise<WorkProject[]> => {
  const { projects } = await getJson<{ projects: WorkProject[] }>({ action: "projectsForStaff", branch, staffCode });
  return projects;
});

export async function fetchProjectById(id: string): Promise<WorkProject | null> {
  const { project } = await getJson<{ project: WorkProject | null }>({ action: "projectById", id });
  return project;
}

export async function createProject(input: {
  branch: string;
  title: string;
  detail?: string;
  expectedResult?: string;
  startDate: string;
  endDate: string;
  assignees: string[];
  /** เดี่ยว = คนเดียวส่งเอง · กลุ่ม = ใครในทีมส่งก็นับ */
  mode?: "single" | "group";
  openTime?: string;
  dueTime?: string;
  answer?: { kind: string; options?: string[]; placeholder?: string };
  /** นับความคืบหน้าแบบไหน (lib/task-inbox.ts) */
  trackMode?: "done" | "workdays" | "amount" | "percent";
  workDays?: number;
  targetAmount?: number;
  unit?: string;
  /** งานย่อยของงานใหญ่ */
  parentId?: string;
  /** ไม่ส่ง = งานครั้งเดียว · "weekly"/"monthly" = เปิดรอบถัดไปให้เองเมื่อถึงกำหนด */
  recurrence?: "weekly" | "monthly";
}): Promise<void> {
  await post({ action: "createProject", ...input });
}

export async function updateProjectDates(id: string, startDate: string, endDate: string, workDays?: number): Promise<void> {
  await post({ action: "updateProjectDates", id, startDate, endDate, ...(workDays ? { workDays } : {}) });
}

export async function updateProjectAssignees(id: string, assignees: string[]): Promise<void> {
  await post({ action: "updateProjectAssignees", id, assignees });
}

export async function updateProjectDetail(input: {
  id: string;
  title: string;
  detail?: string;
  expectedResult?: string;
}): Promise<void> {
  await post({ action: "updateProjectDetail", ...input });
}

export async function setProjectMode(id: string, mode: "single" | "group"): Promise<void> {
  await post({ action: "setProjectMode", id, mode });
}

export async function setProjectStatus(id: string, status: "active" | "done" | "cancelled"): Promise<void> {
  await post({ action: "setProjectStatus", id, status });
}

export async function deleteProject(id: string): Promise<void> {
  await post({ action: "deleteProject", id });
}

export async function addProjectProgress(input: {
  id: string;
  date: string;
  percent: number;
  note: string;
  images?: string[];
  link?: string;
  /** งานนับเนื้องาน: วันนี้ทำเพิ่มไปเท่าไร */
  amount?: number;
}): Promise<void> {
  await post({ action: "addProgress", ...input });
}

/** ส่งงานสมบูรณ์ + หลักฐาน (ต้องมีรูป) — งานหายจากหน้าแจ้งเตือน รอเจ้าของตรวจ */
export async function submitFinalWork(input: { id: string; date: string; note: string; images: string[]; link?: string }): Promise<void> {
  await post({ action: "submitFinal", ...input });
}

export async function deleteProjectProgress(id: string, progressId: string): Promise<void> {
  await post({ action: "deleteProgress", id, progressId });
}

/** แอดมินปรับแถบ % ของงานโดยตรง (เพิ่ม/ลด) — server ตรวจสิทธิ์ว่าเป็นแอดมินจาก session */
export async function setProjectPercent(id: string, percent: number): Promise<void> {
  await post({ action: "setPercent", id, percent });
}

/** แอดมิน "ยืนยันผ่าน" งานของคนคนหนึ่ง — server คิดคะแนน KPI ให้ (เร็ว/ตรงเวลา/แก้ทัน/ช้า) */
export async function reviewApproveWork(input: {
  id: string;
  assignee: string;
  submittedDate: string;
  note?: string;
  /** เจ้าของปรับคะแนนเอง (ไม่ส่ง = ใช้ค่าที่ระบบคิด) */
  points?: number;
  images?: string[];
}): Promise<void> {
  await post({ action: "reviewApprove", ...input });
}

/** แอดมิน "ให้แก้ไข" งานของคนคนหนึ่ง — หัก −1 ทันที + ตั้งกำหนดส่งใหม่ */
export async function reviewRequestFix(input: {
  id: string;
  assignee: string;
  revisedDue: string;
  note?: string;
  points?: number;
  images?: string[];
}): Promise<void> {
  await post({ action: "reviewRequestFix", ...input });
}

/** แอดมินลบผลตรวจที่กดผิด */
export async function deleteProjectReview(id: string, reviewId: string): Promise<void> {
  await post({ action: "deleteReview", id, reviewId });
}

/** คนที่ลงกะไว้วันถัดไป (ทั้งกะเปิด-กะปิด) — ใช้เป็นตัวเลือกคนรับงานต่อ */
export async function fetchHandoverCandidates(
  branch: string,
  date: string
): Promise<{ date: string; candidates: Array<{ staffCode: string; shift: "s1" | "s2" }> }> {
  return getJson<{ date: string; candidates: Array<{ staffCode: string; shift: "s1" | "s2" }> }>({
    action: "handoverCandidates",
    branch,
    date
  });
}

/** ส่งต่องานให้คนถัดไป — ผู้รับรับงานอัตโนมัติ, ประวัติเดิมไม่หาย */
export async function handoverProject(input: {
  id: string;
  to: string;
  date: string;
  note?: string;
  attachments?: string[];
}): Promise<void> {
  await post({ action: "handoverProject", ...input });
}

/** แอดมินบังคับเปลี่ยนผู้รับผิดชอบ — ต้องมีเหตุผล และถูกบันทึกลง log */
export async function forceProjectOwner(input: { id: string; to: string; date: string; note: string }): Promise<void> {
  await post({ action: "forceProjectOwner", ...input });
}

export async function fetchTargetRecords(id: string): Promise<TargetRecord[]> {
  return (await getJson<{ records: TargetRecord[] }>({ action: "targetsFor", id })).records || [];
}

export async function saveTargetRecord(input: { id: string; key: string; status: TargetStatus; images: string[]; note?: string }): Promise<void> {
  await post({ action: "setTarget", ...input });
}
