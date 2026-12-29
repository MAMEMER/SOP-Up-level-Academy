import { test } from "node:test";
import assert from "node:assert/strict";
import { personNumbers, practicalExamScore, SKILL_PART_ENABLED, teachTargetForShifts } from "../lib/kpi-v2-person-numbers.ts";
import type { WorkProject } from "../lib/work-projects.ts";

const base = { targets: {}, projects: [] };
test("excludes missing targets and caps each available achievement", () => {
  assert.deepEqual(personNumbers("A", "2026-12", base), {});
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, teachCount: 15, productSales: 50, productTarget: 100, targets: { teachTarget: 10 } }), { teach: { count: 15, target: 10, base: 10 }, sales: 50 });
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, teachCount: 0, targets: { teachTarget: 10 } }), { teach: { count: 0, target: 10, base: 10 } });
});
test("assigned work counts passed and on-time submissions against the target", () => {
  const project = { id: "a", branch: "bangkae", title: "Task", startDate: "2026-12-01", endDate: "2026-12-05", assignees: ["A"], status: "done", createdBy: "owner", createdAt: "", updatedAt: "", progress: [], reviews: [{ id: "r", assignee: "A", outcome: "ontime_pass", dueDate: "2026-12-05", submittedDate: "2026-12-05", daysLate: 0, points: 0, confirmedBy: "owner", confirmedAt: "2026-12-06" }] } satisfies WorkProject;
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, projects: [project], targets: { assignedOnTimeTarget: 80 } }), { advanced: 100 });
  assert.deepEqual(personNumbers("A", "2026-11", { ...base, projects: [project], targets: { assignedOnTimeTarget: 80 } }), {});
  const late = { ...project, id: "late", reviews: [{ ...project.reviews[0], outcome: "late" as const, submittedDate: "2026-12-06" }] };
  const waiting = { ...project, id: "waiting", reviews: [] };
  const score = personNumbers("A", "2026-12", { ...base, projects: [project, late, waiting], targets: { assignedOnTimeTarget: 100 } }).advanced;
  assert.ok(score !== undefined && Math.abs(score - 100 / 3) < 1e-9);
});

test("revenue scores remain separate and skip missing targets", () => {
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, productSales: 50, productTarget: 100, members: 1, eventCustomers: 0, targets: { memberTarget: 1, eventTarget: 1 } }), { sales: 50, members: 100, events: 0 });
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, productSales: 50, productTarget: 100, members: 1, targets: { memberTarget: 1 } }), { sales: 50, members: 100 });
});

test("hard skills use position requirements and omit missing documents", () => {
  const levels = Object.fromEntries(["cashier", "weekly_event", "stock", "checklist", "cleanliness", "assigned_work"].map(id => [id, { level: 4 }]));
  const all = personNumbers("A", "2026-12", { ...base, position: "temporary", skillLevels: levels });
  assert.deepEqual(all.skill, { met: 6, required: 6 });
  assert.equal(all.advanced, SKILL_PART_ENABLED ? 100 : undefined);
  const partial = personNumbers("A", "2026-12", { ...base, position: "temporary", skillLevels: { cashier: { level: 4 }, weekly_event: { level: 4 }, stock: { level: 4 } } });
  assert.deepEqual(partial.skill, { met: 3, required: 6 });
  assert.equal(partial.advanced, SKILL_PART_ENABLED ? 50 : undefined);
  assert.equal(personNumbers("A", "2026-12", base).skill, undefined);
});

test("zero referrals count when targets exist but missing inputs or targets do not", () => {
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, members: 0, eventCustomers: 0, targets: { memberTarget: 1, eventTarget: 1 } }), { members: 0, events: 0 });
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, members: 0, eventCustomers: 0 }), {});
});

test("teach target follows the share of shifts worked at Senafest", () => {
  assert.equal(teachTargetForShifts(8, 23, 24), 8);
  assert.equal(teachTargetForShifts(4, 16, 23), 3);
  assert.equal(teachTargetForShifts(8, 9, 25), 3);
  assert.equal(teachTargetForShifts(4, 1, 21), 0);
  assert.equal(teachTargetForShifts(4, 0, 20), 0);
  assert.equal(teachTargetForShifts(4, 5, 0), 0);
  assert.equal(teachTargetForShifts(4), 4);
  assert.equal(teachTargetForShifts(undefined, 5, 5), undefined);
  // no Senafest shifts = no chance to teach: the part drops out instead of scoring 0
  assert.deepEqual(personNumbers("A", "2026-12", { ...base, teachCount: 0, senafestShifts: 0, totalShifts: 20, targets: { teachTarget: 4 } }), { teach: { count: 0, target: 0, base: 4, senafestShifts: 0, totalShifts: 20 } });
  // teaching is recorded but not scored for now
  assert.equal(personNumbers("A", "2026-12", { ...base, teachCount: 2, senafestShifts: 16, totalShifts: 23, targets: { teachTarget: 4 } }).advanced, undefined);
});

test("advanced score = practical exam + assigned work", () => {
  // sell all 3s (75), two games: best one counts (pkm 3s = 75, lor 1s ignored), plan partly examined (avg 2 = 50)
  const scores = { sell: [3, 3, 3, 3, 3], "game-pkm": [3, 3, 3, 3, 3], "game-lor": [1, 1, 1, 1, 1], plan: [null, null, null, 1, 3] };
  const exam = practicalExamScore(scores)!;
  assert.deepEqual(exam.groups.map(g => [g.group, g.score]), [["sell", 75], ["game", 75], ["plan", 50]]);
  assert.equal(exam.score, 200 / 3);
  assert.equal(exam.of, 6);
  assert.equal(practicalExamScore({}), undefined);
  assert.equal(practicalExamScore(undefined), undefined);
  assert.equal(personNumbers("A", "2026-12", { ...base, examScores: scores }).advanced, 200 / 3);
  // averaged with assigned work when both exist; teaching does not move it
  const project = { id: "a", branch: "bangkae", title: "Task", startDate: "2026-12-01", endDate: "2026-12-05", assignees: ["A"], status: "done", createdBy: "owner", createdAt: "", updatedAt: "", progress: [], reviews: [{ id: "r", assignee: "A", outcome: "ontime_pass", dueDate: "2026-12-05", submittedDate: "2026-12-05", daysLate: 0, points: 0, confirmedBy: "owner", confirmedAt: "2026-12-06" }] } satisfies WorkProject;
  const withTasks = personNumbers("A", "2026-12", { ...base, examScores: { sell: [4, 4, 4, 4, 4] }, projects: [project], teachCount: 0, targets: { assignedOnTimeTarget: 100, teachTarget: 4 } });
  assert.equal(withTasks.advanced, 100);
});
