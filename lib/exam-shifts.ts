import "server-only";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { allBranchKeys } from "./store-config.ts";
import { BRANCH_SHIFTS_COLLECTION, isHhMm, normalizeBranchShiftConfig } from "./branch-shift-config.ts";
import type { ExamShift } from "./exam-run.ts";

// Bangkok yesterday (overnight), today and tomorrow (early starts).
export async function examShifts(code: string, now: number): Promise<ExamShift[] | null> {
  try {
    if (!hasAdminCredentials()) return null;
    const db = adminDb();
    const days = [-1, 0, 1].map(offset => new Date(now + (7 + offset * 24) * 3600000).toISOString().slice(0, 10));
    const branches = allBranchKeys();
    const cells = days.flatMap(day => branches.map(branch => ({ day, branch })));
    const docs = await db.getAll(...cells.map(({ day, branch }) =>
      db.collection("schedule_shifts").doc(`${branch}__${day}__${code}`)),
      ...branches.map(branch => db.collection(BRANCH_SHIFTS_COLLECTION).doc(branch)));
    // A staff member works in one branch per day. Match fetchShiftPlacement
    // for duplicate cells left over from older schedules.
    const latest = new Map<string, ExamShift & { updated: string }>();
    for (const [i, { day, branch }] of cells.entries()) {
      const cell = docs[i].data();
      if (!cell || ["off", "leave_personal", "leave_sick", "leave_vacation"].includes(cell.assignment)) continue;
      const shift: unknown = cell.assignment;
      if (shift !== "s1" && shift !== "s2") return null;
      const updated = String(cell.updatedAt ?? "");
      const previous = latest.get(day);
      if (previous && previous.updated >= updated) continue;
      const config = normalizeBranchShiftConfig(branch, docs[cells.length + branches.indexOf(branch)].data());
      const time = cell.startTime || config.starts[shift][0];
      if (!isHhMm(time)) return null;
      const start = Date.parse(`${day}T${time}:00+07:00`);
      latest.set(day, { updated, start, end: start + config.workHours * 3600000 });
    }
    return [...latest.values()];
  } catch {
    return null;
  }
}
