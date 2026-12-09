import { test } from "node:test";
import assert from "node:assert/strict";
import { effectiveStatus, findTarget, matchesQuery, summarizeTargets, targetDocId, type TargetRecord } from "../lib/work-targets.ts";

const targets = [
  { key: "0811111111", label: "RadonZ", sub: "Gold", phone: "0811111111" },
  { key: "0822222222", label: "Babe", sub: "Legend", phone: "0822222222" },
  { key: "0833333333", label: "Ping", sub: "Legend", phone: "0833333333" }
];
const rec = (key: string, status: TargetRecord["status"], images: string[] = []): TargetRecord => ({ projectId: "p", key, status, images, by: "UP-003", at: "2026-12-09T00:00:00Z" });

test("a photo always means got, got without a photo falls back to contacted", () => {
  assert.equal(effectiveStatus(undefined), "todo");
  assert.equal(effectiveStatus(rec("a", "contacted", ["https://x/y.jpg"])), "got");
  assert.equal(effectiveStatus(rec("a", "got")), "contacted");
  assert.equal(effectiveStatus(rec("a", "declined")), "declined");
});

test("summary counts every target exactly once", () => {
  const s = summarizeTargets(targets, { "0811111111": rec("0811111111", "got", ["https://x/1.jpg"]), "0822222222": rec("0822222222", "declined") });
  assert.deepEqual(s.counts, { todo: 1, contacted: 0, got: 1, declined: 1 });
  assert.equal(s.reached, 2);
});

test("only keys from the task's own list are accepted", () => {
  assert.equal(findTarget(targets, "0822222222")?.label, "Babe");
  assert.equal(findTarget(targets, "0999999999"), null);
  assert.equal(findTarget(targets, { key: 1 }), null);
});

test("doc id never contains a slash", () => {
  assert.ok(!targetDocId("wp__a/b", "08/1").includes("/"));
});

test("search matches name, rank and phone", () => {
  assert.ok(matchesQuery(targets[1], "legend"));
  assert.ok(matchesQuery(targets[0], "0811"));
  assert.ok(!matchesQuery(targets[0], "babe"));
});
