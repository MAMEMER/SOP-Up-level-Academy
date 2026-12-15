import assert from "node:assert/strict";
import { it } from "node:test";
import { onePerStaffDay } from "../lib/planner-kpi.ts";

it("excludes both trial slots from KPI attendance while keeping roster shifts", () => {
  const shifts = ["reserve_1", "reserve_2", "ICE"].map(staffCode => ({
    staffCode, workDate: "2026-12-15", assignment: "s1"
  }));
  assert.deepEqual(onePerStaffDay(shifts), [shifts[2]]);
});
