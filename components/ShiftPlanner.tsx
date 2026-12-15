"use client";

import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  auditPlan,
  isReserveStaff,
  summariseStaff,
  type PlanCell,
  type ShiftAssignment,
  type ShiftCode
} from "../lib/shift-schedule.ts";
import {
  addStartOption,
  defaultBranchShiftConfig,
  endTimeFor,
  removeStartOption,
  type BranchShiftConfig
} from "../lib/branch-shift-config.ts";
import { generateMonthPlan } from "../lib/shift-auto.ts";
import Link from "next/link";
import {
  gamePresets,
  gamePreset,
  taskPresets,
  taskPreset,
  datesForWeekday,
  dateInMonth,
  holidayName
} from "../lib/planner-activities.ts";
import {
  clearOtherBranchCells,
  fetchBranchShiftConfigs,
  loadMonthPlan,
  savePlanCell,
  saveBranchShiftConfig,
  saveDayEvent,
  setActualStatus,
  setSwap,
  type ActualDoc,
  type DayActivity,
  type EventDoc,
  type PlanDoc
} from "../lib/shift-schedule-store.ts";
import { Save, Timer, TriangleAlert, Zap } from "lucide-react";

type StaffEntry = {
  code: string;
  displayName: string;
  employmentType: "full_time" | "part_time";
  branch: string;
  /** false = ลงกะได้แต่ไม่ถูกคิด KPI (เจ้าของที่มาช่วยหน้าร้าน) */
  scoredByKpi?: boolean;
};

export type PlannerBranch = { key: string; label: string; shortName: string; tag: string; color: string };

/** หนึ่งช่องในตาราง = กะ + เวลาเข้า + สาขาที่เข้ากะวันนั้น (+ ชื่อ สำหรับแถวพนักงานสำรอง) */
type CellValue = { assignment: ShiftAssignment; startTime?: string; branch?: string; reserveName?: string };

// A single dropdown encodes shift + entry time so the owner picks in one click.
// PLAN dropdown = the planned shift only. Leave/absent is what ACTUALLY happened on the
// day (not planned), so it's recorded in the ACTUAL row instead — see onActualChange.
// One distinct accent color per staff so a row reads as "whose" at a glance.
const STAFF_COLORS = ["#4A90D9", "#FF8C42", "#2E9E6B", "#B8477E", "#8F6FE6", "#C9902B"];

// Opaque light tint of a staff color (blend with white) — computed in JS instead of CSS
// color-mix so it renders solidly on every browser (older Safari lacks color-mix, which
// left the sticky name cell transparent = the "see-through" gap the owner reported).
function tintColor(hex: string, pct: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const mix = (c: number) => Math.round(c * pct + 255 * (1 - pct));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

type CellOption = { value: string; label: string; cell: CellValue; branch?: string };

const OFF_OPTION: CellOption = { value: "off", label: "OFF", cell: { assignment: "off" } };

/**
 * ตัวเลือกของช่องหนึ่ง = OFF + ทุกกะของทุกสาขาที่กำลังดูอยู่. เวลาเข้างานมาจากค่าที่เจ้าของ
 * ตั้งไว้ต่อสาขา (แก้ได้ที่แผง "เวลากะ") ไม่ได้ฝังในโค้ด — ช่วงเปิดสาขาใหม่เวลายังไม่นิ่ง.
 */
function buildCellOptions(branches: PlannerBranch[], configs: Record<string, BranchShiftConfig>): CellOption[] {
  const options: CellOption[] = [OFF_OPTION];
  for (const branch of branches) {
    const config = configs[branch.key] ?? defaultBranchShiftConfig(branch.key);
    for (const shift of ["s1", "s2"] as ShiftCode[]) {
      for (const start of config.starts[shift]) {
        options.push({
          // ในช่องตารางที่แคบมาก ป้ายสีของสาขาบอกอยู่แล้วว่าสาขาไหน — label จึงสั้นที่สุด
          value: `${branch.key}|${shift}|${start}`,
          label: `${shift === "s1" ? "ก1" : "ก2"} ${start}`,
          cell: { assignment: shift, startTime: start, branch: branch.key },
          branch: branch.key
        });
      }
    }
  }
  return options;
}

function cellToValue(cell: CellValue | undefined, fallbackBranch: string): string {
  if (!cell || cell.assignment === "off") return "off";
  if (cell.assignment === "s1" || cell.assignment === "s2") {
    const branch = cell.branch || fallbackBranch;
    const start = cell.startTime ?? defaultBranchShiftConfig(branch).starts[cell.assignment][0];
    return `${branch}|${cell.assignment}|${start}`;
  }
  return cell.assignment;
}

function valueToCell(value: string): CellValue {
  if (value === "off" || !value.includes("|")) return { assignment: "off" };
  const [branch, assignment, startTime] = value.split("|");
  if (assignment !== "s1" && assignment !== "s2") return { assignment: "off" };
  return { assignment, startTime, branch };
}

function cellKey(workDate: string, staffCode: string): string {
  return `${workDate}__${staffCode}`;
}

function monthDates(month: string): string[] {
  const [year, mon] = month.split("-").map(Number);
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

function currentMonth(): string {
  // Avoid Date.now-based month drift across timezones by anchoring to Bangkok noon.
  const now = new Date();
  const bkk = new Date(now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60000);
  return `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const WEEKDAY_TH = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

function weekdayLabel(workDate: string): string {
  const day = new Date(`${workDate}T12:00:00+07:00`).getUTCDay();
  return WEEKDAY_TH[day];
}

function isPast(workDate: string): boolean {
  return Date.parse(`${workDate}T23:59:59+07:00`) < Date.now();
}

export function ShiftPlanner({
  staff,
  plannedBy,
  branches
}: {
  staff: StaffEntry[];
  plannedBy: string;
  branches: PlannerBranch[];
}) {
  const [month, setMonth] = useState(currentMonth);
  // "all" = ดูรวมทุกสาขาในตารางเดียว · หรือเลือกดูทีละสาขา
  const [view, setView] = useState<string>(branches.length > 1 ? "all" : branches[0]?.key ?? "bangkae");
  // สาขาที่คำสั่งระดับวัน (กิจกรรม / preset / ดึง clock-in) จะลงให้ — โหมดรวมต้องเลือกเอง
  const [targetBranch, setTargetBranch] = useState<string>(branches[0]?.key ?? "bangkae");
  const [shiftConfigs, setShiftConfigs] = useState<Record<string, BranchShiftConfig>>(() =>
    Object.fromEntries(branches.map((entry) => [entry.key, defaultBranchShiftConfig(entry.key)]))
  );
  const [showTimes, setShowTimes] = useState(false);
  const [newStart, setNewStart] = useState<Record<string, string>>({});
  const [plans, setPlans] = useState<Record<string, CellValue>>({});
  // ทุกแถวที่อ่านมาจริง (ไม่ยุบ) — ใช้ตรวจว่าคนเดียวถูกลงกะหลายสาขาในวันเดียวไหม
  const [rawPlans, setRawPlans] = useState<PlanCell[]>([]);
  // ช่องที่เพิ่งแก้ในจอนี้ (`${staff}__${date}`) — กะสาขาอื่นของช่องนั้นถูกลบไปแล้วจริง
  const [movedKeys, setMovedKeys] = useState<Set<string>>(new Set());
  // กิจกรรมรายวันแยกตามสาขา — โหมด "ทุกสาขา" แสดง/แก้ของสาขาที่เลือกใน "ลงให้สาขา"
  const [eventsByBranch, setEventsByBranch] = useState<Record<string, Record<string, { title: string; activities: DayActivity[] }>>>({});
  const [actuals, setActuals] = useState<Record<string, ActualDoc>>({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAuto, setShowAuto] = useState(false);
  const [autoDaysOff, setAutoDaysOff] = useState<Record<string, number[]>>({});
  const [autoStart, setAutoStart] = useState<Record<string, ShiftCode | "">>({});
  const [autoBusy, setAutoBusy] = useState(false);
  const [presetMode, setPresetMode] = useState<"game" | "task">("game");
  const [presetGame, setPresetGame] = useState(gamePresets[0].key);
  const [presetTask, setPresetTask] = useState(taskPresets[0].key);
  const [presetWeekday, setPresetWeekday] = useState(2); // Tue default
  const [presetTime, setPresetTime] = useState("19:00");
  const [presetMonthDay, setPresetMonthDay] = useState(1); // day-of-month for monthly tasks
  const [reloadNonce, setReloadNonce] = useState(0);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [density, setDensity] = useState<"compact" | "normal" | "large">("normal");
  const [showIssues, setShowIssues] = useState(false);
  const [swapCell, setSwapCell] = useState<{ date: string; staffCode: string } | null>(null);
  const [swapTarget, setSwapTarget] = useState("");
  const [swapNote, setSwapNote] = useState("");

  // สาขาที่ใช้เขียนข้อมูลระดับวัน (กิจกรรม/preset/clock-in): โหมดสาขาเดียวใช้สาขานั้นตรงๆ
  const branch = view === "all" ? targetBranch : view;
  const events = eventsByBranch[branch] ?? {};
  type DayMap = Record<string, { title: string; activities: DayActivity[] }>;
  const setEvents = (update: DayMap | ((prev: DayMap) => DayMap)) =>
    setEventsByBranch((prev) => ({
      ...prev,
      [branch]: typeof update === "function" ? update(prev[branch] ?? {}) : update
    }));
  const dates = useMemo(() => monthDates(month), [month]);
  const viewBranches = useMemo(
    () => (view === "all" ? branches : branches.filter((entry) => entry.key === view)),
    [branches, view]
  );
  const cellOptions = useMemo(() => buildCellOptions(viewBranches, shiftConfigs), [viewBranches, shiftConfigs]);
  const branchByKey = useMemo(() => Object.fromEntries(branches.map((entry) => [entry.key, entry])), [branches]);

  // เวลากะที่เจ้าของตั้งไว้ (ยังไม่เคยตั้ง = ค่าเริ่มต้นจากโค้ด)
  useEffect(() => {
    let alive = true;
    fetchBranchShiftConfigs()
      .then((configs) => {
        if (!alive) return;
        setShiftConfigs(Object.fromEntries(configs.map((config) => [config.branch, config])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    loadMonthPlan(view, month)
      .then((data) => {
        if (!alive) return;
        const planMap: Record<string, CellValue> = {};
        setRawPlans(
          (data.plans as PlanDoc[]).map((plan) => ({
            workDate: plan.workDate,
            staffCode: plan.staffCode,
            assignment: plan.assignment,
            startTime: plan.startTime,
            branch: plan.branch
          }))
        );
        const planStamp: Record<string, string> = {};
        for (const plan of data.plans as PlanDoc[]) {
          const key = cellKey(plan.workDate, plan.staffCode);
          // กันข้อมูลเก่าที่คนเดียวถูกลงไว้สองสาขา: กะทำงานชนะ OFF, ถ้าทำงานทั้งคู่เชื่อช่องที่แก้ล่าสุด
          // (เดิมเอาแถวสุดท้ายที่อ่านได้ = สาขาที่เรียงทีหลังชนะเสมอ → ช่องเด้งข้ามสาขา)
          const existing = planMap[key];
          const working = plan.assignment === "s1" || plan.assignment === "s2";
          if (existing) {
            const existingWorking = existing.assignment === "s1" || existing.assignment === "s2";
            if (existingWorking && !working) continue;
            if (existingWorking === working && (plan.updatedAt ?? "") <= (planStamp[key] ?? "")) continue;
          }
          planMap[key] = { assignment: plan.assignment, startTime: plan.startTime, branch: plan.branch, reserveName: plan.reserveName };
          planStamp[key] = plan.updatedAt ?? "";
        }
        const eventMap: Record<string, Record<string, { title: string; activities: DayActivity[] }>> = {};
        const gameLabels = new Set(gamePresets.map((g) => g.label));
        for (const ev of data.events as EventDoc[]) {
          const activities = ev.activities ?? (ev.game ? [{ game: ev.game, time: ev.time ?? "" }] : []);
          // Drop a stale auto-title that just repeats a game name (it now shows as a chip).
          const title = gameLabels.has(ev.title) ? "" : ev.title;
          (eventMap[ev.branch] ??= {})[ev.workDate] = { title, activities };
        }
        const actualMap: Record<string, ActualDoc> = {};
        for (const actual of data.actuals) {
          // โหมดรวม: แถว ACTUAL เดียวต่อคน-วัน — รวมของทุกสาขา (ตอกบัตรเช้าสุด, ลา/ขาด/สลับจากแถวไหนก็ได้)
          const key = cellKey(actual.workDate, actual.staffCode);
          const current = actualMap[key];
          if (!current) {
            actualMap[key] = actual;
            continue;
          }
          actualMap[key] = {
            ...current,
            ...(actual.clockIn && (!current.clockIn || actual.clockIn < current.clockIn) ? { clockIn: actual.clockIn } : {}),
            leaveType: current.leaveType ?? actual.leaveType,
            absent: current.absent ?? actual.absent,
            swappedTo: current.swappedTo ?? actual.swappedTo
          };
        }
        setPlans(planMap);
        setEventsByBranch(eventMap);
        setActuals(actualMap);
      })
      .catch(() => alive && setError("โหลดตารางไม่สำเร็จ — เช็คสิทธิ์ Firestore"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [view, month, reloadNonce]);

  // Near-real-time clock-in: when the schedule table is opened for the CURRENT month,
  // pull fresh StoreHub clock-ins in the background so the ACTUAL row reflects today's
  // arrivals without waiting for the 12-hour cron. Throttled per browser (localStorage)
  // so re-opening the table doesn't hammer StoreHub. Past months are static — skip.
  useEffect(() => {
    if (month !== currentMonth()) return;
    let alive = true;
    const throttleKey = `sop:clockinSync:${branch}:${month}`;
    const minGapMs = 5 * 60 * 1000; // at most one auto-sync per 5 minutes
    let last = 0;
    try {
      last = Number(window.localStorage.getItem(throttleKey)) || 0;
    } catch {
      last = 0;
    }
    if (Date.now() - last < minGapMs) return;
    try {
      window.localStorage.setItem(throttleKey, String(Date.now()));
    } catch {
      // ignore — throttle is best-effort; the 12h cron is the backstop
    }
    fetch(`/api/storehub/sync-clockin?month=${month}&branch=${branch}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        // reload the month so the freshly-synced clock-ins show; stay silent on
        // failure (non-admin 403 / StoreHub not configured) — cron remains the backstop
        if (alive && data?.ok && data.synced > 0) setReloadNonce((n) => n + 1);
      })
      .catch(() => {
        // silent background sync
      });
    return () => {
      alive = false;
    };
  }, [branch, month]);

  const planCells: PlanCell[] = useMemo(
    () =>
      Object.entries(plans).map(([key, value]) => {
        const [workDate, staffCode] = key.split("__");
        return { workDate, staffCode, assignment: value.assignment, startTime: value.startTime, branch: value.branch };
      }),
    [plans]
  );

  const regularStaff = staff.filter((entry) => !isReserveStaff(entry.code));
  const staffCodes = regularStaff.map((entry) => entry.code);
  /**
   * ตรวจจากแถวจริงทั้งหมด: `planCells` ยุบเหลือหนึ่งช่องต่อคน-วัน (ตารางมีช่องเดียว) ถ้าตรวจจาก
   * ก้อนนั้น การลงซ้อนสองสาขาจะหายไปก่อนถูกเตือน. แถวที่แก้ในจอนี้ทับของเดิมด้วยคีย์เดียวกัน.
   */
  const auditCells = useMemo(() => {
    const full = new Map<string, PlanCell>();
    for (const cell of rawPlans) {
      // ช่องที่เพิ่งแก้ในจอนี้ = กะสาขาอื่นของวันนั้นถูกลบไปแล้ว ไม่ต้องเอามานับเป็นการซ้อน
      if (movedKeys.has(`${cell.staffCode}__${cell.workDate}`)) continue;
      full.set(`${cell.staffCode}__${cell.workDate}__${cell.branch ?? ""}`, cell);
    }
    for (const cell of planCells) {
      full.set(`${cell.staffCode}__${cell.workDate}__${cell.branch ?? ""}`, cell);
    }
    return [...full.values()];
  }, [planCells, rawPlans, movedKeys]);
  const issues = useMemo(() => auditPlan(auditCells, dates, staffCodes), [auditCells, dates, staffCodes]);
  // ref ของ understaffed เป็น `${date}__${branch}` — ตัดเอาเฉพาะวันไว้ไฮไลต์หัวคอลัมน์
  const understaffedDates = new Set(
    issues.filter((i) => i.kind === "understaffed").map((i) => i.ref.split("__")[0])
  );
  const conflictKeys = new Set(
    issues.filter((i) => i.kind === "branch_overlap" || i.kind === "branch_hop").map((i) => i.ref)
  );

  // Name blur and shift selection can arrive together. Serialize writes per reserve slot.
  const pending = useRef(new Map<string, Promise<void>>());
  function saveCell(input: Parameters<typeof savePlanCell>[0]) {
    if (!isReserveStaff(input.staffCode)) return savePlanCell(input);
    const key = cellKey(input.workDate, input.staffCode);
    const previous = pending.current.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => savePlanCell(input)).finally(() => {
      if (pending.current.get(key) === next) pending.current.delete(key);
    });
    pending.current.set(key, next);
    return next;
  }

  /** แก้ชื่อพนักงานสำรองของวันนั้น (เก็บไว้ในช่องเดิม ไม่กระทบกะที่เลือกไว้) */
  async function onReserveNameChange(workDate: string, staffCode: string, name: string) {
    const key = cellKey(workDate, staffCode);
    const previous = plans[key];
    name = name.trim();
    if (name === (previous?.reserveName ?? "")) return;
    const cellBranchKey = previous?.branch || branch;
    // A shift change can fire in the same event cycle as the name blur.
    flushSync(() => setPlans((prev) => ({
      ...prev, [key]: { ...previous, assignment: previous?.assignment ?? "off", branch: cellBranchKey, reserveName: name }
    })));
    try {
      await saveCell({
        branch: cellBranchKey,
        workDate,
        staffCode,
        assignment: previous?.assignment ?? "off",
        startTime: previous?.startTime,
        reserveName: name,
        updatedBy: plannedBy
      });
    } catch {
      setError("บันทึกชื่อไม่สำเร็จ");
    }
  }

  /** สาขาของช่องคน-วัน (ตามกะที่ลงไว้) — ACTUAL/ลา/สลับกะ ต้องลงสาขาเดียวกับกะ ไม่ใช่สาขาที่จอเปิดอยู่ */
  function branchOfCell(workDate: string, staffCode: string): string {
    return plans[cellKey(workDate, staffCode)]?.branch || branch;
  }

  async function onCellChange(workDate: string, staffCode: string, rawValue: string) {
    const key = cellKey(workDate, staffCode);
    const previous = plans[key];
    const cell = valueToCell(rawValue);
    // OFF ไม่มีสาขาของตัวเอง — ใช้สาขาเดิมของช่องนั้น เพื่อให้ลบถูก doc
    const cellBranchKey = cell.branch || previous?.branch || branch;
    setPlans((prev) => ({ ...prev, [key]: { ...cell, branch: cellBranchKey, reserveName: previous?.reserveName } }));
    setMovedKeys((prev) => new Set(prev).add(`${staffCode}__${workDate}`));
    setSavingKey(key);
    try {
      await saveCell({
        branch: cellBranchKey,
        workDate,
        staffCode,
        assignment: cell.assignment,
        startTime: cell.startTime,
        reserveName: previous?.reserveName,
        updatedBy: plannedBy
      });
      // ย้ายสาขา = ลบกะของสาขาเดิมทิ้ง ไม่งั้นค้างเป็น "ลงสองสาขาวันเดียว"
      if (!isReserveStaff(staffCode) && cell.assignment !== "off") await clearOtherBranchCells({ branch: cellBranchKey, workDate, staffCode });
    } catch {
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setSavingKey((current) => (current === key ? null : current));
    }
  }

  async function persistShiftTimes(next: BranchShiftConfig) {
    setShiftConfigs((prev) => ({ ...prev, [next.branch]: next }));
    try {
      const saved = await saveBranchShiftConfig(next);
      setShiftConfigs((prev) => ({ ...prev, [saved.branch]: saved }));
    } catch {
      setError("บันทึกเวลากะไม่สำเร็จ");
    }
  }

  async function persistDay(workDate: string, day: { title: string; activities: DayActivity[] }) {
    try {
      await saveDayEvent({ branch, workDate, title: day.title, activities: day.activities, updatedBy: plannedBy });
    } catch {
      setError("บันทึกกิจกรรมไม่สำเร็จ");
    }
  }

  async function onEventBlur(workDate: string, title: string) {
    const trimmed = title.trim();
    const day = { title: trimmed, activities: events[workDate]?.activities ?? [] };
    setEvents((prev) => ({ ...prev, [workDate]: day }));
    await persistDay(workDate, day);
  }

  async function removeActivity(workDate: string, index: number) {
    const day = events[workDate];
    if (!day) return;
    const next = { ...day, activities: day.activities.filter((_, i) => i !== index) };
    setEvents((prev) => ({ ...prev, [workDate]: next }));
    await persistDay(workDate, next);
  }

  // Recurring activity preset: e.g. every Tuesday = Pokémon 19:00 → ADDS the activity
  // (with a game logo) to every matching weekday — multiple games can share a day/time
  // since the store has space for parallel events. Dedupes exact game+time.
  async function applyActivityPreset(gameKey: string, weekday: number, time: string) {
    const preset = gamePresets.find((g) => g.key === gameKey);
    if (!preset) return;
    const targetDates = datesForWeekday(month, weekday);
    setError(null);
    const updated: Record<string, { title: string; activities: DayActivity[] }> = {};
    setEvents((prev) => {
      const next = { ...prev };
      for (const d of targetDates) {
        const existing = next[d] ?? { title: "", activities: [] };
        const already = existing.activities.some((a) => a.game === preset.key && a.time === time);
        const day = already ? existing : { ...existing, activities: [...existing.activities, { game: preset.key, time, title: preset.label }] };
        next[d] = day;
        updated[d] = day;
      }
      return next;
    });
    try {
      await Promise.all(Object.entries(updated).map(([d, day]) => saveDayEvent({ branch, workDate: d, title: day.title, activities: day.activities, updatedBy: plannedBy })));
    } catch {
      setError("ลงกิจกรรมไม่สำเร็จ");
    }
  }

  // Recurring WORK task: drop a Stock งานประจำ (Sleeve weekly / Single card monthly) onto
  // the grid. Weekly → every matching weekday; monthly → one chosen day-of-month. The chip
  // links to the task's checklist so it "ขึ้นในวันที่กำหนด". Dedupes exact task+time.
  async function applyTaskPreset(taskKey: string, weekday: number, monthDay: number) {
    const preset = taskPresets.find((t) => t.key === taskKey);
    if (!preset) return;
    const time = preset.defaultTime; // stock งานประจำ has no fixed time
    const targetDates = preset.cadence === "weekly" ? datesForWeekday(month, weekday) : [dateInMonth(month, monthDay)];
    setError(null);
    const updated: Record<string, { title: string; activities: DayActivity[] }> = {};
    setEvents((prev) => {
      const next = { ...prev };
      for (const d of targetDates) {
        const existing = next[d] ?? { title: "", activities: [] };
        const already = existing.activities.some((a) => a.game === preset.key);
        const day = already
          ? existing
          : { ...existing, activities: [...existing.activities, { game: preset.key, time, title: preset.label }] };
        next[d] = day;
        updated[d] = day;
      }
      return next;
    });
    try {
      await Promise.all(
        Object.entries(updated).map(([d, day]) =>
          saveDayEvent({ branch, workDate: d, title: day.title, activities: day.activities, updatedBy: plannedBy })
        )
      );
    } catch {
      setError("ลงงานในตารางไม่สำเร็จ");
    }
  }

  // ACTUAL status (leave/absent) — a real event on the day, recorded in the ACTUAL row.
  async function onActualChange(workDate: string, staffCode: string, status: "normal" | "leave_personal" | "leave_sick" | "leave_vacation" | "leave_event" | "absent") {
    const key = cellKey(workDate, staffCode);
    const cellBranchKey = branchOfCell(workDate, staffCode);
    setActuals((prev) => {
      const base = prev[key] ?? ({ branch: cellBranchKey, month: workDate.slice(0, 7), workDate, staffCode, updatedAt: "", updatedBy: plannedBy } as ActualDoc);
      const next: ActualDoc = { ...base };
      next.leaveType =
        status === "leave_personal"
          ? "personal"
          : status === "leave_sick"
            ? "sick"
            : status === "leave_vacation"
              ? "vacation"
              : status === "leave_event"
                ? "event"
                : undefined;
      next.absent = status === "absent" ? true : undefined;
      return { ...prev, [key]: next };
    });
    try {
      await setActualStatus({ branch: cellBranchKey, workDate, staffCode, status, updatedBy: plannedBy });
    } catch {
      setError("บันทึกสถานะจริงไม่สำเร็จ");
    }
  }

  // Manual "save everything" fallback in case an auto-save didn't land. Re-persists the
  // full current grid: plans, day activities, and any actual leave/absent overrides
  // (clock-in stays owned by the StoreHub sync).
  async function saveAll() {
    setSyncMsg("กำลังบันทึกทั้งหมด…");
    try {
      const jobs: Promise<unknown>[] = [];
      for (const [key, cell] of Object.entries(plans)) {
        const [workDate, staffCode] = key.split("__");
        // แต่ละช่องบันทึกลงสาขาของช่องนั้นเอง — เดิมใช้สาขาที่จอเปิดอยู่ = ทุกคนถูกก๊อปไปอีกสาขา
        jobs.push(saveCell({ reserveName: cell.reserveName, branch: cell.branch || branch, workDate, staffCode, assignment: cell.assignment, startTime: cell.startTime, updatedBy: plannedBy }));
      }
      for (const [eventBranch, days] of Object.entries(eventsByBranch)) {
        for (const [workDate, day] of Object.entries(days)) {
          if (day.title || day.activities.length) jobs.push(saveDayEvent({ branch: eventBranch, workDate, title: day.title, activities: day.activities, updatedBy: plannedBy }));
        }
      }
      for (const [key, actual] of Object.entries(actuals)) {
        const status = actual.leaveType === "personal" ? "leave_personal" : actual.leaveType === "sick" ? "leave_sick" : actual.leaveType === "vacation" ? "leave_vacation" : actual.leaveType === "event" ? "leave_event" : actual.absent ? "absent" : null;
        if (status) {
          const [workDate, staffCode] = key.split("__");
          jobs.push(setActualStatus({ branch: branchOfCell(workDate, staffCode), workDate, staffCode, status, updatedBy: plannedBy }));
        }
      }
      await Promise.all(jobs);
      setSyncMsg(`บันทึกแล้ว ${jobs.length} รายการ`);
    } catch {
      setSyncMsg("บันทึกบางส่วนไม่สำเร็จ ลองอีกครั้ง");
    }
  }

  async function confirmSwap() {
    if (!swapCell || !swapTarget) return;
    const { date, staffCode } = swapCell;
    const key = cellKey(date, staffCode);
    const cellBranchKey = branchOfCell(date, staffCode);
    setActuals((prev) => {
      const base = prev[key] ?? ({ branch: cellBranchKey, month: date.slice(0, 7), workDate: date, staffCode, updatedAt: "", updatedBy: plannedBy } as ActualDoc);
      return { ...prev, [key]: { ...base, swappedTo: swapTarget, swapNote: swapNote || undefined, leaveType: undefined, absent: undefined } };
    });
    setSwapCell(null);
    setSwapTarget("");
    const note = swapNote;
    setSwapNote("");
    try {
      await setSwap({ branch: cellBranchKey, workDate: date, staffCode, swappedTo: swapTarget, note, updatedBy: plannedBy });
    } catch {
      setError("บันทึกการสลับไม่สำเร็จ");
    }
  }

  async function syncClockIn() {
    setSyncMsg("กำลังดึง clock-in จาก StoreHub…");
    try {
      const res = await fetch(`/api/storehub/sync-clockin?month=${month}&branch=${branch}`);
      const data = await res.json();
      if (res.ok) {
        setSyncMsg(`ดึง clock-in สำเร็จ ${data.synced} รายการ`);
        setReloadNonce((n) => n + 1);
      } else if (res.status === 503) {
        setSyncMsg("StoreHub ยังไม่ได้ตั้งค่า (env)");
      } else {
        setSyncMsg("ดึงไม่สำเร็จ");
      }
    } catch {
      setSyncMsg("ดึงไม่สำเร็จ");
    }
  }

  function toggleDayOff(code: string, weekday: number) {
    setAutoDaysOff((prev) => {
      const current = prev[code] ?? [];
      const next = current.includes(weekday) ? current.filter((d) => d !== weekday) : [...current, weekday];
      return { ...prev, [code]: next };
    });
  }

  // Generate a whole month in one click, then the owner tweaks by hand. Writes every
  // cell to Firestore, overwriting the current month's plan.
  async function applyAuto() {
    // จัดให้เฉพาะคนประจำสาขาที่กำลังดู (ดูรวม = ทุกคน) และลงกะที่สาขาประจำของแต่ละคน —
    // เดิมลงทุกคนไปสาขาเดียว ทำให้คนบางแคไปโผล่ตารางเสนาฯ ทั้งเดือน
    const homeOf = (code: string) => staff.find((s) => s.code === code)?.branch || branches[0]?.key || "bangkae";
    const planStaff = view === "all" ? regularStaff : regularStaff.filter((s) => homeOf(s.code) === view);
    const scopeLabel = view === "all" ? "ทุกสาขา" : branches.find((b) => b.key === view)?.shortName ?? view;
    if (!window.confirm(`จัดกะอัตโนมัติทับแผนเดือน ${month} ของ${scopeLabel} (${planStaff.length} คน)? (ปรับเองทีหลังได้)`)) return;
    setAutoBusy(true);
    setError(null);
    try {
      // จัดแยกทีละสาขา — กติกา "อย่างน้อย 2 คน/วัน มีทั้งกะ 1 และกะ 2" ต้องจริงในแต่ละสาขา ไม่ใช่แค่รวมกัน
      const homes = [...new Set(planStaff.map((s) => homeOf(s.code)))];
      const cells = homes.flatMap((home) =>
        generateMonthPlan({
          month,
          staff: planStaff
            .filter((s) => homeOf(s.code) === home)
            .map((s) => ({
              code: s.code,
              daysOff: autoDaysOff[s.code] ?? [],
              ...(autoStart[s.code] ? { startShift: autoStart[s.code] as ShiftCode } : {})
            }))
        })
      );
      // เวลาเข้างานเริ่มต้นต้องเป็นของสาขาประจำคนนั้น (เสนาฯ ก1 09:30 ไม่ใช่ 09:00 ของบางแค)
      const placed = cells.map((cell) => {
        const home = homeOf(cell.staffCode);
        const startTime =
          cell.assignment === "s1" || cell.assignment === "s2" ? (shiftConfigs[home] ?? defaultBranchShiftConfig(home)).starts[cell.assignment][0] : cell.startTime;
        return { ...cell, branch: home, startTime };
      });
      // persist all cells (savePlanCell ลบกะค้างของสาขาอื่นวันเดียวกันให้เอง) แล้วโหลดใหม่ทั้งเดือน
      await Promise.all(
        placed.map((cell) =>
          savePlanCell({ branch: cell.branch, workDate: cell.workDate, staffCode: cell.staffCode, assignment: cell.assignment, startTime: cell.startTime, updatedBy: plannedBy })
        )
      );
      setReloadNonce((n) => n + 1);
      setShowAuto(false);
    } catch {
      setError("จัดกะอัตโนมัติไม่สำเร็จ");
    } finally {
      setAutoBusy(false);
    }
  }

  return (
    <section className="shift-planner">
      <header className="shift-planner__bar">
        <div className="shift-planner__month">
          <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="เดือนก่อน">‹</button>
          <strong>{month}</strong>
          <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="เดือนถัดไป">›</button>
        </div>
        {branches.length > 1 ? (
          <div className="shift-planner__branches" role="group" aria-label="เลือกสาขา">
            <button
              type="button"
              className={view === "all" ? "is-active" : ""}
              onClick={() => setView("all")}
              style={view === "all" ? { background: "var(--color-ink)", borderColor: "var(--color-ink)" } : undefined}
            >
              ทุกสาขา
            </button>
            {branches.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={view === entry.key ? "is-active" : ""}
                onClick={() => {
                  setView(entry.key);
                  setTargetBranch(entry.key);
                }}
                style={
                  view === entry.key
                    ? { background: entry.color, borderColor: entry.color }
                    : { borderColor: entry.color, color: entry.color }
                }
              >
                <span className="shift-planner__branch-dot" style={{ background: entry.color }} />
                {entry.shortName}
              </button>
            ))}
          </div>
        ) : null}
        <div className="shift-planner__bar-right">
          <p className="shift-planner__hint">กะ1 = เปิดร้าน · กะ2 = ปิดร้าน · ทำงาน 9 ชม.</p>
          <button type="button" className="shift-planner__auto-btn" onClick={() => setShowTimes((v) => !v)}>
            <Timer className="ui-inline-icon" size={14} aria-hidden="true" /> ตั้งเวลากะ
          </button>
          <button type="button" className="shift-planner__auto-btn" onClick={() => setShowAuto((v) => !v)}>
            <Zap className="ui-inline-icon" size={14} aria-hidden="true" /> จัดกะอัตโนมัติ
          </button>
          <button type="button" className="shift-planner__auto-btn" onClick={syncClockIn}>
            ดึง clock-in StoreHub
          </button>
          <div className="shift-planner__density">
            <span>ขนาด</span>
            {(["compact", "normal", "large"] as const).map((d) => (
              <button key={d} type="button" className={density === d ? "is-active" : ""} onClick={() => setDensity(d)}>
                {d === "compact" ? "เล็ก" : d === "normal" ? "ปกติ" : "ใหญ่"}
              </button>
            ))}
          </div>
        </div>
      </header>
      <div className="shift-planner__save-bar">
        <span className="shift-planner__autosave-note">บันทึกอัตโนมัติทุกการแก้ไข</span>
        <button type="button" className="shift-planner__save-btn" onClick={saveAll}><Save className="ui-inline-icon" size={14} aria-hidden="true" /> บันทึกทั้งหมด</button>
      </div>

      {swapCell ? (
        <div className="shift-planner__swap-bar">
          <span>
            สลับกะ: <strong>{staff.find((s) => s.code === swapCell.staffCode)?.displayName}</strong> วันที่ {swapCell.date.slice(-2)} → ให้
          </span>
          <select value={swapTarget} onChange={(e) => setSwapTarget(e.target.value)}>
            <option value="">เลือกคน</option>
            {regularStaff.filter((s) => s.code !== swapCell.staffCode).map((s) => (
              <option key={s.code} value={s.code}>{s.displayName}</option>
            ))}
          </select>
          <input value={swapNote} onChange={(e) => setSwapNote(e.target.value)} placeholder="เหตุผล (เช่น ติดธุระ)" />
          <button type="button" className="primary-action" onClick={confirmSwap} disabled={!swapTarget}>ยืนยันสลับ</button>
          <button type="button" className="btn-soft" onClick={() => { setSwapCell(null); setSwapTarget(""); setSwapNote(""); }}>ยกเลิก</button>
        </div>
      ) : null}

      {syncMsg ? <p className="shift-planner__sync-msg">{syncMsg}</p> : null}

      {showTimes ? (
        <section className="shift-planner__times">
          <p className="shift-planner__times-head">
            เวลาเข้างานของแต่ละกะ — เพิ่ม/ลบได้เอง เวลาเลิกงานคิดจากกะละ {shiftConfigs[branches[0]?.key ?? ""]?.workHours ?? 9} ชั่วโมงอัตโนมัติ
          </p>
          <div className="shift-planner__times-grid">
            {branches.map((entry) => {
              const config = shiftConfigs[entry.key] ?? defaultBranchShiftConfig(entry.key);
              return (
                <div key={entry.key} className="shift-planner__times-card" style={{ borderColor: entry.color }}>
                  <p className="shift-planner__times-branch" style={{ color: entry.color }}>
                    <span className="shift-planner__branch-dot" style={{ background: entry.color }} />
                    {entry.label}
                  </p>
                  {(["s1", "s2"] as ShiftCode[]).map((shift) => (
                    <div key={shift} className="shift-planner__times-shift">
                      <span className="shift-planner__times-label">{shift === "s1" ? "กะ 1 (เปิดร้าน)" : "กะ 2 (ปิดร้าน)"}</span>
                      <div className="shift-planner__times-list">
                        {config.starts[shift].map((start) => (
                          <span key={start} className="shift-planner__time-chip">
                            {start}–{endTimeFor(config, start)}
                            <button
                              type="button"
                              aria-label={`ลบเวลา ${start}`}
                              onClick={() => void persistShiftTimes(removeStartOption(config, shift, start))}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="shift-planner__times-add">
                        <input
                          type="time"
                          value={newStart[`${entry.key}|${shift}`] ?? ""}
                          onChange={(e) => setNewStart((prev) => ({ ...prev, [`${entry.key}|${shift}`]: e.target.value }))}
                          aria-label={`เวลาเข้างานใหม่ ${shift === "s1" ? "กะ 1" : "กะ 2"} ${entry.shortName}`}
                        />
                        <button
                          type="button"
                          className="btn-soft"
                          onClick={() => {
                            const time = newStart[`${entry.key}|${shift}`] ?? "";
                            if (!time) return;
                            void persistShiftTimes(addStartOption(config, shift, time));
                            setNewStart((prev) => ({ ...prev, [`${entry.key}|${shift}`]: "" }));
                          }}
                        >
                          เพิ่มเวลา
                        </button>
                      </div>
                    </div>
                  ))}
                  <label className="shift-planner__times-close">
                    ร้านปิด
                    <input
                      type="time"
                      value={config.closeTime ?? ""}
                      onChange={(e) => void persistShiftTimes({ ...config, closeTime: e.target.value })}
                    />
                    <small>ใส่ไว้เพื่อให้ระบบเตือนวันที่ไม่มีใครอยู่ถึงเวลาปิดร้าน</small>
                  </label>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {view === "all" ? (
        <p className="shift-planner__target">
          กิจกรรม / งานประจำ / ดึง clock-in จะลงที่สาขา
          <select value={targetBranch} onChange={(e) => setTargetBranch(e.target.value)}>
            {branches.map((entry) => (
              <option key={entry.key} value={entry.key}>{entry.shortName}</option>
            ))}
          </select>
          (การลงกะในตารางเลือกสาขาได้ในช่องแต่ละวันอยู่แล้ว)
        </p>
      ) : null}

      <div className="shift-planner__preset-bar">
        <span className="shift-planner__preset-label">ลงกิจกรรมประจำ:</span>
        <select value={presetMode} onChange={(e) => setPresetMode(e.target.value as "game" | "task")}>
          <option value="game">อีเวนต์เกม</option>
          <option value="task">งาน Stock</option>
        </select>
        {presetMode === "game" ? (
          <>
            <select value={presetGame} onChange={(e) => setPresetGame(e.target.value)}>
              {gamePresets.map((g) => (
                <option key={g.key} value={g.key}>{g.label}</option>
              ))}
            </select>
            <span>ทุก</span>
            <select value={presetWeekday} onChange={(e) => setPresetWeekday(Number(e.target.value))}>
              {WEEKDAY_TH.map((w, wd) => (
                <option key={wd} value={wd}>{w}</option>
              ))}
            </select>
            <input type="time" value={presetTime} onChange={(e) => setPresetTime(e.target.value)} />
            <button type="button" className="shift-planner__preset-apply" onClick={() => applyActivityPreset(presetGame, presetWeekday, presetTime)}>
              ลงทั้งเดือน
            </button>
          </>
        ) : (
          <>
            <select value={presetTask} onChange={(e) => setPresetTask(e.target.value)}>
              {taskPresets.map((t) => (
                <option key={t.key} value={t.key}>{t.label} ({t.cadence === "weekly" ? "รายสัปดาห์" : "รายเดือน"})</option>
              ))}
            </select>
            {taskPreset(presetTask)?.cadence === "weekly" ? (
              <>
                <span>ทุก</span>
                <select value={presetWeekday} onChange={(e) => setPresetWeekday(Number(e.target.value))}>
                  {WEEKDAY_TH.map((w, wd) => (
                    <option key={wd} value={wd}>{w}</option>
                  ))}
                </select>
                <button type="button" className="shift-planner__preset-apply" onClick={() => applyTaskPreset(presetTask, presetWeekday, presetMonthDay)}>
                  ลงทั้งเดือน
                </button>
              </>
            ) : (
              <>
                <span>วันที่</span>
                <select value={presetMonthDay} onChange={(e) => setPresetMonthDay(Number(e.target.value))}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <button type="button" className="shift-planner__preset-apply" onClick={() => applyTaskPreset(presetTask, presetWeekday, presetMonthDay)}>
                  ลงวันนี้
                </button>
              </>
            )}
          </>
        )}
      </div>

      {showAuto ? (
        <section className="shift-auto">
          <p className="shift-auto__title">จัดกะอัตโนมัติเดือน {month} — ตั้งวันหยุดประจำ + กะเริ่ม แล้วกดจัดให้ทีเดียว (ปรับเองทีหลังได้)</p>
          <div className="shift-auto__grid">
            {regularStaff.map((s) => (
              <div key={s.code} className="shift-auto__row">
                <span className="shift-auto__name">{s.displayName}</span>
                <div className="shift-auto__days">
                  <span className="shift-auto__label">หยุดประจำ:</span>
                  {WEEKDAY_TH.map((w, wd) => (
                    <button
                      key={wd}
                      type="button"
                      className={(autoDaysOff[s.code] ?? []).includes(wd) ? "shift-auto__day is-off" : "shift-auto__day"}
                      onClick={() => toggleDayOff(s.code, wd)}
                    >
                      {w}
                    </button>
                  ))}
                </div>
                <label className="shift-auto__start">
                  เริ่ม
                  <select value={autoStart[s.code] ?? ""} onChange={(e) => setAutoStart((prev) => ({ ...prev, [s.code]: e.target.value as ShiftCode | "" }))}>
                    <option value="">อัตโนมัติ</option>
                    <option value="s1">กะ1</option>
                    <option value="s2">กะ2</option>
                  </select>
                </label>
              </div>
            ))}
          </div>
          <div className="shift-auto__actions">
            <button type="button" className="primary-action" onClick={applyAuto} disabled={autoBusy}>
              {autoBusy ? "กำลังจัด…" : "จัดกะทั้งเดือน"}
            </button>
            <button type="button" className="btn-soft" onClick={() => setShowAuto(false)}>ยกเลิก</button>
          </div>
        </section>
      ) : null}

      {error ? <p className="shift-planner__error">{error}</p> : null}

      {issues.length > 0 ? (
        <div className="shift-planner__warn">
          <button type="button" className="shift-planner__warn-toggle" onClick={() => setShowIssues((v) => !v)}>
            <TriangleAlert className="ui-inline-icon" size={14} aria-hidden="true" /> {issues.length} คำเตือน {showIssues ? "▲" : "▼"}
          </button>
          {showIssues ? (
            <ul className="shift-planner__issues">
              {issues.map((issue) => (
                <li key={`${issue.kind}-${issue.ref}`} className={`shift-planner__issue shift-planner__issue--${issue.kind}`}>
                  {issue.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="shift-planner__ok">แผนสมดุล — ทุกวันมีคนพอ และกะเฉลี่ยดี</p>
      )}

      {loading ? (
        <p className="shift-planner__loading">กำลังโหลดตาราง…</p>
      ) : (
        <div className="shift-planner__scroll">
          <table className={`shift-planner__grid shift-planner__grid--${density}`}>
            <thead>
              <tr>
                <th className="shift-planner__sticky">พนักงาน</th>
                {dates.map((date) => {
                  const holiday = holidayName(date);
                  return (
                    <th key={date} className={`${understaffedDates.has(date) ? "shift-planner__day shift-planner__day--warn" : "shift-planner__day"}${holiday ? " shift-planner__day--holiday" : ""}`}>
                      <span className="shift-planner__daynum">{Number(date.slice(-2))}</span>
                      <span className="shift-planner__weekday">{weekdayLabel(date)}</span>
                      {holiday ? <span className="shift-planner__holiday" title={holiday}>{holiday}</span> : null}
                    </th>
                  );
                })}
                <th className="shift-planner__summary-head">สรุป</th>
              </tr>
              <tr>
                <th className="shift-planner__sticky shift-planner__event-label">กิจกรรม</th>
                {dates.map((date) => {
                  const ev = events[date];
                  return (
                    <th key={date} className="shift-planner__event-cell">
                      {ev?.activities?.length ? (
                        <div className="shift-planner__acts">
                          {ev.activities.map((act, i) => {
                            const preset = gamePreset(act.game);
                            const task = taskPreset(act.game);
                            const label = preset?.label ?? task?.label ?? act.title ?? act.game;
                            return (
                              <span key={i} className={`shift-planner__act${task ? " shift-planner__act--task" : ""}`} title={`${label}${act.time ? ` ${act.time}` : ""}${task ? " — เปิด checklist" : ""}`}>
                                {preset ? <img src={preset.logo} alt={preset.label} /> : null}
                                {task ? <span className="shift-planner__act-badge">{task.badge}</span> : null}
                                {task ? (
                                  <Link href={task.href} className="shift-planner__act-name shift-planner__act-link">{label}</Link>
                                ) : (
                                  <span className="shift-planner__act-name">{label}</span>
                                )}
                                {act.time ? <span className="shift-planner__act-time">{act.time}</span> : null}
                                <button type="button" onClick={() => removeActivity(date, i)} aria-label="ลบ">×</button>
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                      <input
                        value={ev?.title ?? ""}
                        placeholder={ev?.activities?.length ? "โน้ต" : "—"}
                        onChange={(e) => setEvents((prev) => ({ ...prev, [date]: { title: e.target.value, activities: prev[date]?.activities ?? [] } }))}
                        onBlur={(e) => onEventBlur(date, e.target.value)}
                        aria-label={`กิจกรรมวันที่ ${date}`}
                      />
                    </th>
                  );
                })}
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.map((entry, staffIndex) => {
                const summary = summariseStaff(entry.code, planCells);
                const actualLeaveCount = dates.filter((d) => actuals[cellKey(d, entry.code)]?.leaveType).length;
                const color = STAFF_COLORS[staffIndex % STAFF_COLORS.length];
                return (
                  <tr key={entry.code} style={{ ["--staff-color" as string]: color }}>
                    <th className="shift-planner__sticky shift-planner__staff">
                      {/* opaque bg as an absolute layer = fills the full row height even in
                          Safari (sticky cells there don't paint bg for the whole cell) */}
                      <span className="shift-planner__staff-bg" style={{ background: tintColor(color, 0.12) }} />
                      <span className="shift-planner__staff-fill">
                        <span className="shift-planner__staff-chip" style={{ borderColor: color, background: "#fff" }}>
                          <span className="shift-planner__staff-dot" style={{ background: color }} />
                          <span className="shift-planner__staff-name" style={{ color }}>{entry.displayName}</span>
                          <span className="shift-planner__staff-type">{isReserveStaff(entry.code) ? "" : entry.employmentType === "full_time" ? "Full" : "Part"}</span>
                        </span>
                      </span>
                    </th>
                    {dates.map((date) => {
                      const key = cellKey(date, entry.code);
                      const cell = plans[key];
                      const value = cellToValue(cell, branch);
                      const working = cell?.assignment === "s1" || cell?.assignment === "s2";
                      const cellBranchKey = cell?.branch || branches[0]?.key || "bangkae";
                      const cellBranch = branchByKey[cellBranchKey];
                      // สีของช่อง = สีสาขา (แยกสาขาให้เห็นชัด) ไม่ใช่สีประจำตัวพนักงาน
                      const tone = working ? cellBranch?.color ?? color : color;
                      const conflicted = conflictKeys.has(`${entry.code}__${date}`);
                      const actual = actuals[key];
                      const actualStatus = actual?.leaveType === "personal" ? "leave_personal" : actual?.leaveType === "sick" ? "leave_sick" : actual?.leaveType === "vacation" ? "leave_vacation" : actual?.leaveType === "event" ? "leave_event" : actual?.absent ? "absent" : "normal";
                      const late = actualStatus === "normal" && actual?.clockIn && plans[key]?.startTime && actual.clockIn > (plans[key]?.startTime ?? "");
                      return (
                        <td
                          key={date}
                          className={`shift-planner__cell${conflicted ? " shift-planner__cell--conflict" : ""}`}
                          style={{ background: working ? `${tone}18` : undefined }}
                        >
                          {working && !isReserveStaff(entry.code) && viewBranches.length > 1 ? (
                            <span className="shift-planner__branch-tag" style={{ background: tone }}>
                              {cellBranch?.tag ?? cellBranchKey.slice(0, 2)}
                            </span>
                          ) : null}
                          {isReserveStaff(entry.code) ? (
                            <input
                              key={`${key}-${cell?.reserveName ?? ""}`}
                              type="text"
                              className="shift-planner__reserve-name"
                              placeholder="ชื่อวันนี้"
                              maxLength={80}
                              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                              defaultValue={cell?.reserveName ?? ""}
                              onBlur={(e) => onReserveNameChange(date, entry.code, e.target.value)}
                              aria-label={`ชื่อ${entry.displayName} วันที่ ${date}`}
                            />
                          ) : null}
                          <select
                            value={value}
                            onChange={(e) => onCellChange(date, entry.code, e.target.value)}
                            disabled={savingKey === key}
                            className={
                              cell?.assignment === "s1" ? "sel-s1" : cell?.assignment === "s2" ? "sel-s2" : "sel-off"
                            }
                            style={working ? { borderColor: tone, color: tone } : undefined}
                          >
                            {/* ช่องที่ลงไว้ด้วยเวลาที่ถูกลบออกจากตัวเลือกไปแล้ว ยังต้องแสดงค่าเดิมได้ */}
                            {cellOptions.some((option) => option.value === value) ? null : (
                              <option value={value}>{`${cellBranch?.tag ?? ""} ${cell?.assignment === "s1" ? "ก1" : "ก2"} ${cell?.startTime ?? ""}`.trim()}</option>
                            )}
                            <option value="off">OFF</option>
                            {viewBranches.map((entry) => (
                              <optgroup key={entry.key} label={entry.shortName}>
                                {cellOptions
                                  .filter((option) => option.branch === entry.key)
                                  .map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                  ))}
                              </optgroup>
                            ))}
                          </select>
                          {!isReserveStaff(entry.code) && <>
                          {actual?.swappedTo ? (
                            <span className="shift-planner__actual shift-planner__actual--swap" title={actual.swapNote ? `เพราะ ${actual.swapNote}` : "สลับกะ"}>
                              ⇄ {staff.find((s) => s.code === actual.swappedTo)?.displayName ?? actual.swappedTo}
                            </span>
                          ) : actualStatus === "normal" && actual?.clockIn ? (
                            <span className={`shift-planner__actual shift-planner__actual--${late ? "late" : "ontime"}`}>เข้า {actual.clockIn}</span>
                          ) : null}
                          <div className="shift-planner__actual-row">
                            <select
                              className={`shift-planner__actual-sel${actualStatus !== "normal" || actual?.swappedTo ? " shift-planner__actual-sel--flag" : ""}`}
                              value={actualStatus}
                              onChange={(e) => onActualChange(date, entry.code, e.target.value as "normal" | "leave_personal" | "leave_sick" | "leave_vacation" | "leave_event" | "absent")}
                              title="สิ่งที่เกิดขึ้นจริง (ลา/ขาด/ออกอีเวนต์)"
                            >
                              <option value="normal">ตามจริง</option>
                              <option value="leave_personal">ลากิจ</option>
                              <option value="leave_sick">ลาป่วย</option>
                              <option value="leave_vacation">ลาพักร้อน</option>
                              <option value="leave_event">ออกอีเวนต์</option>
                              <option value="absent">ขาด</option>
                            </select>
                            <button type="button" className="shift-planner__swap-btn" title="สลับกะให้คนอื่น" onClick={() => { setSwapCell({ date, staffCode: entry.code }); setSwapTarget(""); setSwapNote(""); }}>⇄</button>
                          </div>
                          </>}
                        </td>
                      );
                    })}
                    <td className="shift-planner__summary">
                      <span>รวม {summary.totalWorkDays}</span>
                      <span>ก1 {summary.s1Count} · ก2 {summary.s2Count}</span>
                      <span>ลา {actualLeaveCount}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th className="shift-planner__sticky">เข้างาน/วัน</th>
                {dates.map((date) => {
                  const working = planCells.filter(
                    (cell) => cell.workDate === date && (cell.assignment === "s1" || cell.assignment === "s2")
                  );
                  const perBranch = viewBranches.map((entry) => ({
                    entry,
                    count: working.filter((cell) => (cell.branch || branches[0]?.key) === entry.key).length
                  }));
                  const short = perBranch.some((row) => row.count > 0 && row.count < 2);
                  return (
                    <td key={date} className={short ? "shift-planner__count shift-planner__count--warn" : "shift-planner__count"}>
                      {viewBranches.length > 1 ? (
                        <span className="shift-planner__count-split">
                          {perBranch.map((row) => (
                            <span key={row.entry.key} style={{ color: row.count ? row.entry.color : undefined }}>
                              {row.count || "–"}
                            </span>
                          ))}
                        </span>
                      ) : (
                        working.length || ""
                      )}
                    </td>
                  );
                })}
                <th />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
