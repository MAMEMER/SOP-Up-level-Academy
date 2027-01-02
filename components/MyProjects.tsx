"use client";

import { useCallback, useEffect, useState } from "react";
import { EvidencePhotosInput } from "./EvidencePhotosInput.tsx";
import { ProjectHandoverPanel } from "./ProjectHandoverPanel.tsx";
import { ProjectMeter } from "./ProjectMeter.tsx";
import { ProjectProgressList } from "./ProjectProgressList.tsx";
import { displayNameFor, employeeDirectory } from "../lib/employee-directory.ts";
import { addProjectProgress, deleteProjectProgress, fetchProjectsForStaff, setProjectPercent } from "../lib/work-projects-store.ts";
import { ANSWER_KIND_LABEL, answerNeedsInput } from "../lib/checklist-overrides.ts";
import {
  MODE_LABEL,
  PROJECT_STATUS_LABEL,
  RECURRENCE_LABEL,
  currentPercent,
  isSingleDay,
  needsSubmitToday,
  progressAuthorsOn,
  progressCount,
  projectMode,
  submitWindowState,
  sortProjects,
  stackedCycles,
  teamNeedsProgressToday,
  totalDays,
  validateProgressInput,
  type WorkProject
} from "../lib/work-projects.ts";

// หน้าของคนทำ: โปรเจกต์ที่ได้รับมอบหมาย + ช่องอัปเดต progress.
// เพิ่ม progress ตอนไหนก็ได้ (หลายครั้งต่อวันได้ เผื่อเข้ามาทำนอกเวลา) แต่วันละครั้งเป็นอย่างน้อย —
// วันไหนยังไม่ลง จะมีแถบเตือนค้างอยู่บนการ์ดจนกว่าจะลง.
export function MyProjects({
  branch,
  staffCode,
  today,
  readOnly = false,
  isAdmin = false
}: {
  branch: string;
  staffCode: string | null;
  today: string;
  readOnly?: boolean;
  /** เจ้าของ/แอดมิน — โชว์ตัวปรับแถบ % ได้โดยตรง (เพิ่ม/ลด) */
  isAdmin?: boolean;
}) {
  const [projects, setProjects] = useState<WorkProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!staffCode) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setProjects(sortProjects(await fetchProjectsForStaff(branch, staffCode)));
      setLoadError(null);
    } catch {
      // เดิมกลืน error แล้วโชว์ "ยังไม่มีงาน" — งานที่สั่งมาแล้วหายไปเงียบๆ แยกไม่ออกจาก "ไม่มีงานจริงๆ"
      setProjects([]);
      setLoadError("โหลดงานที่มอบหมายไม่สำเร็จ — ลองรีเฟรชอีกครั้ง ถ้ายังไม่ขึ้นแจ้งแอดมิน");
    } finally {
      setLoading(false);
    }
  }, [branch, staffCode]);

  useEffect(() => {
    void load();
  }, [load]);

  // ตัวเลือกสำรองตอนส่งต่องาน (ใช้เมื่อยังไม่ได้วางกะของวันถัดไป)
  const staffOptions = employeeDirectory
    .filter((entry) => entry.branch === branch)
    .map((entry) => ({ code: entry.code, displayName: entry.displayName }));

  if (!staffCode) return <p className="assign-work__empty">บัญชีนี้ยังไม่ผูกกับรหัสพนักงาน — ยังไม่มีงานที่มอบหมาย</p>;
  if (loading) return <p className="assign-work__empty">กำลังโหลด…</p>;
  if (loadError) return <p className="project-progress-form__error">{loadError}</p>;
  if (projects.length === 0) return <p className="assign-work__empty">ยังไม่มีงานที่มอบหมายให้คุณ</p>;

  return (
    <div className="project-list">
      {projects.map((project) => {
        const needsToday = needsSubmitToday(project, today, staffCode);
        const single = isSingleDay(project);
        const open = openId === project.id;
        const stack = project.recurrence && project.status === "active" ? stackedCycles(projects, project) : 0;
        return (
          <section key={project.id} className="project-card soft-card">
            <div className="project-card__head">
              <div>
                <strong>{project.title}</strong>
                <em>
                  {project.startDate} → {project.endDate} · รวม {totalDays(project.startDate, project.endDate)} วัน ·{" "}
                  {project.assignees.map(displayNameFor).join(", ")}
                </em>
              </div>
              <span className="project-card__status">
                {MODE_LABEL[projectMode(project)]}
                {single ? " · วันเดียว" : ""} · {PROJECT_STATUS_LABEL[project.status]}
              </span>
            </div>

            {project.recurrence ? (
              <p className={stack > 1 ? "project-card__nudge" : "project-card__detail"}>
                ทำซ้ำ{RECURRENCE_LABEL[project.recurrence.frequency]}
                {stack > 1 ? ` · ค้างมา ${stack} รอบแล้ว (ยังไม่ปิดงานรอบก่อนหน้า)` : ""}
              </p>
            ) : null}

            {project.detail ? <p className="project-card__detail">{project.detail}</p> : null}
            {project.expectedResult ? <p className="project-card__detail">งานเสร็จคือ: {project.expectedResult}</p> : null}

            <ProjectMeter project={project} today={today} />

            {isAdmin ? (
              <AdminPercentControl project={project} startPercent={currentPercent(project)} onSaved={load} />
            ) : null}

            {project.status === "active" ? (
              needsToday ? (
                <p className="project-card__nudge">
                  {single
                    ? "งานนี้ต้องส่งภายในวันนี้"
                    : projectMode(project) === "group"
                      ? "วันนี้ยังไม่มีใครอัปเดต — งานนี้ต้องมีคนส่ง progress อย่างน้อยวันละ 1 ครั้ง (ใครในทีมก็ได้)"
                      : "วันนี้คุณยังไม่ได้ส่ง progress — งานเดี่ยว ต้องส่งเอง"}
                </p>
              ) : (
                <p className="project-card__done-today">
                  วันนี้อัปเดตแล้ว {progressCount(project, today)} ครั้ง · โดย{" "}
                  {progressAuthorsOn(project, today).map(displayNameFor).join(", ")} · ทำต่อแล้วส่งเพิ่มได้เรื่อยๆ
                </p>
              )
            ) : null}

            {/* ส่งต่องาน — อยู่ในการ์ดเดียวกับงาน ไม่ต้องไปอีกหน้า */}
            {!readOnly ? (
              <ProjectHandoverPanel
                project={project}
                branch={branch}
                today={today}
                staffCode={staffCode}
                isAdmin={isAdmin}
                staffOptions={staffOptions}
                onDone={load}
              />
            ) : null}

            {project.status === "active" && !readOnly ? (
              <ProgressForm
                project={project}
                today={today}
                startPercent={currentPercent(project)}
                onSaved={load}
              />
            ) : null}

            <button type="button" className="project-card__toggle" onClick={() => setOpenId(open ? null : project.id)}>
              {open ? "ซ่อนความคืบหน้ารายวัน" : "ดูความคืบหน้ารายวัน"}
            </button>
            {open ? (
              <ProjectProgressList
                project={project}
                today={today}
                onDelete={
                  readOnly
                    ? undefined
                    : async (progressId) => {
                        await deleteProjectProgress(project.id, progressId);
                        await load();
                      }
                }
              />
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function nowHhMm(): string {
  return new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
}

// เจ้าของ/แอดมินปรับแถบ % ของงานได้โดยตรง — เพิ่ม/ลด แล้วกดบันทึก
// (คนละช่องกับ "ส่ง progress" ของคนทำที่ต้องเขียนโน้ต) ใช้ตอนคนทำลง % ผิด
// หรืออยากปรับให้ตรงหน้างานจริง. บันทึกแล้วขึ้น log ว่าเป็นแอดมินปรับ.
function AdminPercentControl({
  project,
  startPercent,
  onSaved
}: {
  project: WorkProject;
  startPercent: number;
  onSaved: () => Promise<void>;
}) {
  const [percent, setPercent] = useState(startPercent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // เมื่อ progress ใหม่เข้ามา (คนทำลงเพิ่ม/รีโหลด) ให้เด้งค่าเริ่มต้นตามของจริง
  useEffect(() => {
    setPercent(startPercent);
  }, [startPercent]);

  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  const changed = percent !== startPercent;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await setProjectPercent(project.id, percent);
      setSaved(true);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ปรับ % ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-percent">
      <span className="admin-percent__label">แอดมินปรับแถบ %</span>
      <div className="admin-percent__row">
        <button type="button" onClick={() => { setPercent((p) => clamp(p - 5)); setSaved(false); }} disabled={busy || percent <= 0} aria-label="ลด 5%">−5</button>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={percent}
          onChange={(e) => { setPercent(clamp(Number(e.target.value))); setSaved(false); }}
          aria-label="ปรับเปอร์เซ็นต์งาน"
        />
        <button type="button" onClick={() => { setPercent((p) => clamp(p + 5)); setSaved(false); }} disabled={busy || percent >= 100} aria-label="เพิ่ม 5%">+5</button>
        <strong className="admin-percent__value">{percent}%</strong>
      </div>
      {changed ? (
        <button type="button" className="primary-action admin-percent__save" onClick={save} disabled={busy}>
          {busy ? "กำลังบันทึก…" : `บันทึกเป็น ${percent}%`}
        </button>
      ) : saved ? (
        <span className="admin-percent__ok">บันทึกแล้ว</span>
      ) : null}
      {error ? <p className="project-progress-form__error">{error}</p> : null}
    </div>
  );
}

function ProgressForm({
  project,
  today,
  startPercent,
  onSaved
}: {
  project: WorkProject;
  today: string;
  startPercent: number;
  onSaved: () => Promise<void>;
}) {
  const [percent, setPercent] = useState(startPercent);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const invalid = validateProgressInput({ percent, note });
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await addProjectProgress({
        id: project.id,
        date: today,
        // งานวันเดียวไม่มี % ระหว่างทาง — ส่งแล้วคือจบ
        percent: isSingleDay(project) ? 100 : percent,
        note: note.trim(),
        images: photos.split("\n").map((url) => url.trim()).filter(Boolean),
        link: link.trim() || undefined
      });
      setNote("");
      setPhotos("");
      setLink("");
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  const single = isSingleDay(project);
  const window = submitWindowState(project, nowHhMm());
  const tooEarly = window === "before_open";
  const needsPhoto = project.answer?.kind === "photo" || answerNeedsInput(project.answer);

  return (
    <div className="project-progress-form">
      <p className="assign-work__label">{single ? "ส่งงานนี้" : "ส่ง progress ของวันนี้"}</p>
      <p className="project-progress-form__rule">
        {single
          ? "งานวันเดียว — ส่งครั้งเดียวจบ"
          : projectMode(project) === "group"
            ? "ใครในทีมส่งก็ได้ · อย่างน้อยวันละ 1 ครั้ง · ส่งซ้ำได้จนกว่างานจะเสร็จ (100% = ปิดงาน)"
            : "งานเดี่ยว — ส่งเองอย่างน้อยวันละ 1 ครั้ง · ส่งซ้ำได้จนกว่างานจะเสร็จ (100% = ปิดงาน)"}
        {project.timing?.openTime || project.timing?.dueTime
          ? ` · เวลา ${project.timing?.openTime || ""}${project.timing?.dueTime ? `–${project.timing.dueTime}` : ""}`
          : ""}
        {needsPhoto ? ` · ต้อง${ANSWER_KIND_LABEL[project.answer!.kind]}` : ""}
      </p>
      {tooEarly ? (
        <p className="shared-checklist__answer-hint">เริ่มส่งได้ตั้งแต่ {project.timing?.openTime}</p>
      ) : null}
      {single ? null : (
      <label className="project-progress-form__percent">
        ตอนนี้เสร็จไปแล้วกี่ % ({percent}%)
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={percent}
          onChange={(e) => setPercent(Number(e.target.value))}
        />
      </label>
      )}
      <textarea
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={
          isSingleDay(project)
            ? "ทำอะไรไปบ้าง / ผลลัพธ์เป็นยังไง"
            : "วันนี้ทำอะไรไปบ้าง เช่น จัดของขึ้นชั้น 3 ตู้ · ถ่ายรูปสินค้าเสร็จ 20 รายการ"
        }
      />
      {/* แนบรูปได้ทุกครั้งที่อัปเดต — เจ้าของจะได้เห็นหน้างานจริงของแต่ละครั้ง ไม่ใช่แค่ตัวเลข % */}
      <EvidencePhotosInput value={photos} onChange={setPhotos} label="แนบรูปหน้างาน (ถ้ามี)" />
      <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="ลิงก์งาน (ถ้ามี)" inputMode="url" />
      {error ? <p className="project-progress-form__error">{error}</p> : null}
      <button
        type="button"
        className="primary-action"
        onClick={submit}
        disabled={busy || !note.trim() || tooEarly || (project.answer?.kind === "photo" && !photos.trim())}
      >
        {busy ? "กำลังส่ง…" : single ? "ส่งงาน (เสร็จแล้ว)" : `ส่ง progress (${percent}%)`}
      </button>
    </div>
  );
}
