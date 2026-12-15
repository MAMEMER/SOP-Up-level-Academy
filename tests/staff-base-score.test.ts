import test from "node:test";
import assert from "node:assert/strict";
import { staffBaseScoreBreakdown } from "../lib/staff-base-score.ts";
import type { MistakeRecord } from "../lib/mistake-log.ts";

const record = (id: string, staffCode: string, options: Partial<MistakeRecord> = {}): MistakeRecord => ({
  id, staffCode, branch: "bangkae", date: "2026-12-10", taskCode: "1.1.1", level: "unintentional",
  note: "fixture", recordedBy: "admin@example.com", createdAt: "2026-12-10T10:00:00.000Z", ...options
});

test("base score breakdown reports first unintentional as training with no deduction", () => {
  const result = staffBaseScoreBreakdown([record("a", "A")], "A", "2026-12");
  assert.equal(result.groups[0].score, 100);
  assert.equal(result.groups[0].deducted, 0);
  assert.equal(result.groups[0].records, 1);
  assert.equal(result.history[0].firstUnintentional, true);
  assert.equal(result.history[0].points, 0);
});

test("voided records remain visible but do not affect score", () => {
  const item = record("a", "A", { decision: { result: "voided", by: "owner", at: "2026-12-11T10:00:00.000Z" } });
  const result = staffBaseScoreBreakdown([item], "A", "2026-12");
  assert.equal(result.history[0].status, "voided");
  assert.equal(result.history[0].points, 0);
  assert.equal(result.groups[0].score, 100);
  assert.equal(result.groups[0].records, 0);
});

test("intentional record sets its group to zero and appears in history", () => {
  const result = staffBaseScoreBreakdown([record("a", "A", { level: "intentional" })], "A", "2026-12");
  assert.equal(result.groups[0].score, 0);
  assert.equal(result.history[0].points, null);
});

test("appealed and decided records show their review status", () => {
  const result = staffBaseScoreBreakdown([
    record("appealed", "A", { appeal: { text: "ขอทบทวน", at: "2026-12-11T10:00:00.000Z" } }),
    record("decided", "A", { decision: { result: "upheld", by: "owner", at: "2026-12-12T10:00:00.000Z" } })
  ], "A", "2026-12");
  assert.deepEqual(result.history.map((line) => line.status), ["decided", "appealed"]);
});

test("breakdown includes only the caller's records and selected month", () => {
  const own = record("own", "A", { level: "negligent" });
  const result = staffBaseScoreBreakdown([own, record("other", "B"), record("old", "A", { date: "2026-11-30" })], "A", "2026-12");
  assert.deepEqual(result.history.map((line) => line.id), ["own"]);
  assert.equal(result.groups[0].deducted, 10);
});

test("empty month returns full base scores and no history", () => {
  const result = staffBaseScoreBreakdown([], "A", "2026-12");
  assert.deepEqual(result.groups.map(({ score, deducted, records }) => ({ score, deducted, records })), [
    { score: 100, deducted: 0, records: 0 }, { score: 100, deducted: 0, records: 0 }
  ]);
  assert.deepEqual(result.history, []);
});
