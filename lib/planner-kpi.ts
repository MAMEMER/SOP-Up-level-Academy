import { shortReadCache } from "./short-read-cache.ts";
import { isReserveStaff } from "./shift-schedule.ts";
import type { ClockEvent, LeaveRecord, ShiftSchedule } from "./performance-score.ts";
import type { AttendanceSource } from "./performance-score-data.ts";
import { restListCollection } from "./firestore-rest.ts";
import { defaultShiftStart } from "./shift-schedule.ts";
import type { MeetingNote } from "./meeting-notes.ts";

// Builds the KPI attendance source from the LIVE Firestore planner: the shift plan
// (schedule_shifts) supplies scheduled shifts + planned leave, and schedule_actual
// supplies StoreHub clock-in + any actual leave the owner logged. The employee code
// in the planner (ICE/Boom/Leo) is exactly the KPI employeeName, so no mapping needed.

type ShiftDoc = { branch?: string; workDate?: string; staffCode?: string; assignment?: string; startTime?: string; updatedAt?: string };
type ActualDoc = { branch?: string; workDate?: string; staffCode?: string; clockIn?: string; leaveType?: string; swappedTo?: string };

const isWorking = (assignment?: string) => assignment === "s1" || assignment === "s2";

/** 1 กะต่อคน-วัน: กะทำงานชนะ OFF/ลา, ถ้าทำงานทั้งคู่เชื่อช่องที่แก้ล่าสุด */
export function onePerStaffDay(shifts: ShiftDoc[]): ShiftDoc[] {
  const byKey = new Map<string, ShiftDoc>();
  for (const shift of shifts) {
    if (!shift.workDate || !shift.staffCode || isReserveStaff(shift.staffCode)) continue;
    const key = `${shift.workDate}__${shift.staffCode}`;
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, shift);
      continue;
    }
    const nextWorks = isWorking(shift.assignment);
    const currentWorks = isWorking(current.assignment);
    if (nextWorks !== currentWorks) {
      if (nextWorks) byKey.set(key, shift);
      continue;
    }
    if ((shift.updatedAt ?? "") > (current.updatedAt ?? "")) byKey.set(key, shift);
  }
  return [...byKey.values()];
}

/** รวม schedule_actual ของทุกสาขาเป็น 1 แถวต่อคน-วัน (ตอกบัตรเช้าสุด, ลา/สลับกะจากแถวไหนก็ได้) */
export function mergeActuals(actuals: ActualDoc[]): ActualDoc[] {
  const byKey = new Map<string, ActualDoc>();
  for (const actual of actuals) {
    if (!actual.workDate || !actual.staffCode) continue;
    const key = `${actual.workDate}__${actual.staffCode}`;
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, { ...actual });
      continue;
    }
    if (actual.clockIn && (!current.clockIn || actual.clockIn < current.clockIn)) current.clockIn = actual.clockIn;
    if (!current.leaveType && actual.leaveType) current.leaveType = actual.leaveType;
    if (!current.swappedTo && actual.swappedTo) current.swappedTo = actual.swappedTo;
  }
  return [...byKey.values()];
}

function addHoursIso(startIso: string, hours: number): string {
  return new Date(Date.parse(startIso) + hours * 3600 * 1000).toISOString();
}

// Keep the raw cross-branch rows intact. Attendance and parcel scoring
// intentionally resolve actuals differently.
function readPlannerRows() {
  return Promise.all([
    restListCollection<ShiftDoc>("schedule_shifts"),
    restListCollection<ActualDoc>("schedule_actual")
  ]);
}

// REST failures can return empty arrays. Retry those on the next request.
const plannerCache = shortReadCache(readPlannerRows, ([shifts, actuals]) => shifts.length > 0 && actuals.length > 0);
export const fetchPlannerRows = plannerCache.read;
export const invalidatePlannerCache = plannerCache.clear;

/**
 * KPI เป็นของ "คน" ไม่ใช่ของสาขา — คนที่ไปเข้ากะเสนาเฟสต์ต้องถูกนับเหมือนเข้ากะบางแค.
 * จึงอ่านทุกสาขารวมกัน แล้วยุบให้เหลือ 1 กะต่อคนต่อวัน (ข้อมูลเก่าที่ถูกบันทึกซ้ำสองสาขา
 * เชื่อช่องที่แก้ล่าสุด) และตอกบัตรเอาเวลาเข้าที่เช้าสุดของวันนั้น.
 * `_branch` คงไว้ให้ผู้เรียกเดิมไม่ต้องแก้ — ไม่ได้ใช้กรองแล้ว.
 */
// Lazy: meeting-notes/staff-store are server-only; a static import would break unit tests of this file.
type MeetingInputs = { notes: MeetingNote[]; activeCodes: string[]; codeByEmail?: Record<string, string> };

async function loadMeetingInputs(): Promise<MeetingInputs> {
  try {
    const [{ fetchMeetingNotes }, { listStaff }] = await Promise.all([import("./meeting-notes.ts"), import("./staff-store.ts")]);
    const notes = (await fetchMeetingNotes()).filter((note) => note.meetingTime);
    if (!notes.length) return { notes, activeCodes: [] };
    const staff = await listStaff();
    const activeStaff = staff.filter((person) => person.active && person.onRoster && person.code && !isReserveStaff(person.code));
    const activeCodes = activeStaff.map((person) => person.code as string);
    const codeByEmail = Object.fromEntries(activeStaff.map((person) => [person.email.toLowerCase(), person.code as string]));
    return { notes, activeCodes, codeByEmail };
  } catch {
    return { notes: [], activeCodes: [] };
  }
}

export async function fetchAttendanceSource(
  _branch?: string,
  rows = fetchPlannerRows(),
  meetingInputs: Promise<MeetingInputs> = loadMeetingInputs()
): Promise<AttendanceSource> {
  const [allShifts, allActuals] = await rows;
  const shifts = onePerStaffDay(allShifts);
  const actuals = mergeActuals(allActuals);

  const schedules: ShiftSchedule[] = [];
  const clockEvents: ClockEvent[] = [];
  const leaves: LeaveRecord[] = [];
  // Days the person is rostered but scheduled OFF. Lets attendance tell an off-day clock-in
  // (came in / covered a shift) apart from a truly unattributable one (see performance-score).
  const offDays: { employeeName: string; workDate: string }[] = [];

  // Swapped shifts: the original isn't expected to work (someone else covers), so drop
  // their scheduled shift that day = no missing-clock-in penalty. Same for ออกอีเวนต์
  // (leaveType "event"): they work off-site, so no shop clock-in is expected — and it is
  // not leave, so it never counts against any leave allowance.
  const swapped = new Set(
    actuals
      .filter((a) => (a.swappedTo || a.leaveType === "event") && a.workDate && a.staffCode)
      .map((a) => `${a.workDate}__${a.staffCode}`)
  );

  for (const s of shifts) {
    if (!s.workDate || !s.staffCode) continue;
    if (swapped.has(`${s.workDate}__${s.staffCode}`)) continue;
    if (s.assignment === "s1" || s.assignment === "s2") {
      // ไม่ได้ใส่เวลาเข้า = เวลาแรกของกะนั้นในสาขาที่ลงกะ (เสนาฯ ก2 ≠ 11:30 ของบางแค — ไม่งั้นโดนนับสายผิด)
      const start = s.startTime || defaultShiftStart(s.assignment, s.branch);
      const scheduledStart = `${s.workDate}T${start}:00+07:00`;
      schedules.push({
        employeeName: s.staffCode,
        workDate: s.workDate,
        scheduledStart,
        scheduledEnd: addHoursIso(scheduledStart, 9),
        shiftLabel: `live ${start}`,
        source: "live"
      });
    } else if (s.assignment === "leave_personal") {
      leaves.push({ employeeName: s.staffCode, workDate: s.workDate, type: "personal", source: "live" });
    } else if (s.assignment === "leave_sick") {
      leaves.push({ employeeName: s.staffCode, workDate: s.workDate, type: "sick", source: "live" });
    } else if (s.assignment === "leave_vacation") {
      leaves.push({ employeeName: s.staffCode, workDate: s.workDate, type: "vacation", source: "live" });
    } else if (s.assignment === "off") {
      offDays.push({ employeeName: s.staffCode, workDate: s.workDate });
    }
  }

  for (const a of actuals) {
    if (!a.workDate || !a.staffCode) continue;
    if (a.clockIn) {
      clockEvents.push({
        employeeName: a.staffCode,
        workDate: a.workDate,
        clockIn: `${a.workDate}T${a.clockIn}:00+07:00`,
        source: "storehub"
      });
    }
    // Actual leave logged on the day overrides the plan for KPI (no attendance penalty).
    if (a.leaveType === "personal" || a.leaveType === "sick" || a.leaveType === "vacation") {
      leaves.push({ employeeName: a.staffCode, workDate: a.workDate, type: a.leaveType, source: "live" });
    }
  }

  // Annual leave-allowance eligibility: a leave record only counts against the yearly
  // sick/personal allowance if it fell on a day the person was supposed to work. A PLANNED
  // leave (assignment=leave_sick/leave_personal) has no s1/s2 shift, so it is absent from
  // `schedules` and would otherwise be dropped by scheduledLeaveRecords() — under-counting
  // leave (ticket bP6dfamNSqXQb7TAWVD3). Build a schedule set that also treats every leave
  // day as a scheduled work day. This set is used ONLY for allowance eligibility, never for
  // attendance/missing-clock-in penalties, so a synthetic shift here can't add a false penalty.
  const annualSchedules: ShiftSchedule[] = [...schedules];
  const scheduledDayKeys = new Set(schedules.map((s) => `${s.workDate}__${s.employeeName}`));
  for (const l of leaves) {
    const key = `${l.workDate}__${l.employeeName}`;
    if (scheduledDayKeys.has(key)) continue;
    scheduledDayKeys.add(key);
    const scheduledStart = `${l.workDate}T09:00:00+07:00`;
    annualSchedules.push({
      employeeName: l.employeeName,
      workDate: l.workDate,
      scheduledStart,
      scheduledEnd: addHoursIso(scheduledStart, 9),
      shiftLabel: "leave (allowance-eligibility only)",
      source: "live"
    });
  }

  // การนัดหมาย (บันทึกการประชุมที่ใส่เวลานัดหมาย): พนักงาน active ทุกคนต้อง clock-in ภายใน
  // เวลานี้ ต่อให้วันนั้นไม่มีตารางกะ — ใส่เป็น "กะเสมือน" (source: manual) เฉพาะคนที่ยังไม่มี
  // กะจริงวันนั้น (มีกะจริงอยู่แล้ว = คะแนนกะจริงคุมอยู่ ไม่ต้องซ้อนหัก) แล้วปล่อยให้
  // calculateAttendanceScore หักคะแนนมาสาย/ขาด clock-in ด้วยอัตราเดียวกับกะปกติ
  // (เนมขอ 2 ม.ค. 70 — ตัดคะแนนเหมือนมาสาย ไม่ใช่กฎใหม่).
  const { notes: meetingNotes, activeCodes, codeByEmail = {} } = await meetingInputs;
  const mandatoryMeetings = meetingNotes.filter(
    (note) => note.meetingTime && /^\d{2}:\d{2}$/.test(note.meetingTime) && /^\d{4}-\d{2}-\d{2}$/.test(note.date)
  );
  if (mandatoryMeetings.length && activeCodes.length) {
    // ออกอีเวนต์นอกร้านวันนั้น = ไม่ต้องเข้าประชุม (ทำงานอยู่ข้างนอก)
    const offSite = new Set(actuals.filter((a) => a.leaveType === "event").map((a) => `${a.workDate}__${a.staffCode}`));
    const shiftByKey = new Map(schedules.map((s) => [`${s.workDate}__${s.employeeName}`, s]));
    for (const note of mandatoryMeetings) {
      const meetingStart = `${note.date}T${note.meetingTime}:00+07:00`;
      // เลือกพนักงานเฉพาะรายไว้ = หักเฉพาะคนที่ถูกเลือก (ไม่เลือก = active ทุกคนเหมือนเดิม) — เนมขอ 2 ม.ค. 70
      const picked = note.requiredStaffEmails?.length
        ? new Set(note.requiredStaffEmails.map((email) => codeByEmail[email.trim().toLowerCase()]).filter(Boolean))
        : null;
      for (const code of picked ? activeCodes.filter((c) => picked.has(c)) : activeCodes) {
        const key = `${note.date}__${code}`;
        if (offSite.has(key)) continue;
        const real = shiftByKey.get(key);
        if (real) {
          // มีกะจริงอยู่แล้ว: ถ้านัดประชุมเช้ากว่าเวลาเข้ากะ ต้อง clock-in ตามเวลานัดแทน (หักครั้งเดียว ไม่ซ้อน)
          if (Date.parse(meetingStart) < Date.parse(real.scheduledStart)) {
            real.scheduledStart = meetingStart;
            real.shiftLabel = `${real.shiftLabel} · นัดหมายประชุม ${note.meetingTime}`;
          }
          continue;
        }
        const virtual: ShiftSchedule = {
          employeeName: code,
          workDate: note.date,
          scheduledStart: meetingStart,
          scheduledEnd: addHoursIso(meetingStart, 1),
          shiftLabel: `นัดหมายประชุม: ${note.title}`,
          source: "manual"
        };
        schedules.push(virtual);
        shiftByKey.set(key, virtual);
      }
    }
  }

  return { schedules, clockEvents, leaves, annualSchedules, offDays };
}
