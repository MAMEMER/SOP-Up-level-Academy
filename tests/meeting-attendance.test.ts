import assert from "node:assert/strict";
import { it } from "node:test";
import { fetchAttendanceSource } from "../lib/planner-kpi.ts";
import { calculateAttendanceScore } from "../lib/performance-score.ts";

const note = { id: "m1", title: "ประชุมประจำเดือน", date: "2027-01-05", meetingTime: "10:00", detail: "x", createdBy: "a", createdAt: "2027-01-02", acknowledgedBy: [] as string[] };

it("meeting time = clock-in deadline for every active staff, shift or not", async () => {
  const shifts = [{ staffCode: "ICE", workDate: "2027-01-05", assignment: "s1", startTime: "11:30", branch: "bangkae" }];
  const actuals = [
    { staffCode: "ICE", workDate: "2027-01-05", clockIn: "09:55" },
    { staffCode: "Leo", workDate: "2027-01-05", clockIn: "10:40" },
    { staffCode: "Ev", workDate: "2027-01-05", leaveType: "event" }
  ];
  const src = await fetchAttendanceSource(undefined, Promise.resolve([shifts, actuals]), Promise.resolve({ notes: [note], activeCodes: ["ICE", "Leo", "Boom", "Ev"] }));
  const byName = Object.fromEntries(src.schedules.map((s) => [s.employeeName, s]));
  assert.equal(src.schedules.filter((s) => s.employeeName === "ICE").length, 1, "no double shift");
  assert.equal(byName.ICE.scheduledStart, "2027-01-05T10:00:00+07:00", "earlier meeting overrides shift start");
  assert.equal(byName.Boom.scheduledStart, "2027-01-05T10:00:00+07:00", "no shift still expected");
  assert.equal(byName.Ev, undefined, "off-site event exempt");
  const score = calculateAttendanceScore({ schedules: src.schedules, clockEvents: src.clockEvents, leaveRecords: src.leaves }, Date.parse("2027-01-06T00:00:00+07:00"));
  const who = (score.deductions ?? []).map((d: { detail?: string }) => d.detail ?? "").join("\n");
  assert.match(who, /Leo/);
  assert.match(who, /Boom/);
  assert.doesNotMatch(who, /ICE/);
});

it("notes without a meeting time change nothing", async () => {
  const src = await fetchAttendanceSource(undefined, Promise.resolve([[], []]), Promise.resolve({ notes: [{ ...note, meetingTime: undefined }], activeCodes: ["ICE"] }));
  assert.equal(src.schedules.length, 0);
});

it("picked staff only: unpicked staff are not expected to clock in", async () => {
  const picked = { ...note, requiredStaffEmails: ["leo@x.com"] };
  const src = await fetchAttendanceSource(
    undefined,
    Promise.resolve([[], []]),
    Promise.resolve({ notes: [picked], activeCodes: ["ICE", "Leo"], codeByEmail: { "ice@x.com": "ICE", "leo@x.com": "Leo" } })
  );
  assert.deepEqual(src.schedules.map((s) => s.employeeName), ["Leo"]);
});
