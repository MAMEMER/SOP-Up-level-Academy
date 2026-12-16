import assert from "node:assert/strict";
import test from "node:test";
import { profileFromSessions, roundEndIso, sanitizeSession, type SkillSession } from "../lib/skill-sessions.ts";

const ses = (skillId: string, scores: number[], at: string, by = "แชมป์"): SkillSession => ({ id: at + skillId, staffCode: "UP-008", skillId, scores, note: "", at, by, createdAt: at });

test("profile takes the latest score per criterion across partial sessions", () => {
  const list = [
    ses("event", [2, 0, 0, 0, 0], "2026-12-16T05:00:00.000Z"),
    ses("event", [0, 3, 4, 0, 0], "2026-12-23T12:00:00.000Z", "เนม"),
    ses("event", [3, 0, 0, 0, 0], "2026-12-20T05:00:00.000Z")
  ];
  assert.deepEqual(profileFromSessions(list).event, [3, 3, 4, 0, 0]);
});

test("legacy sheet scores are the base, sessions override; until cuts later sessions", () => {
  const base = { sell: [1, 1, 1, 1, 1] };
  const list = [ses("sell", [0, 4, 0, 0, 0], "2026-12-16T05:00:00.000Z"), ses("sell", [4, 0, 0, 0, 0], "2027-01-03T05:00:00.000Z")];
  assert.deepEqual(profileFromSessions(list, base, roundEndIso("2026-12")).sell, [1, 4, 1, 1, 1]);
  assert.deepEqual(base.sell, [1, 1, 1, 1, 1]);
  assert.equal(roundEndIso("2026-12"), "2026-12-31T17:00:00.000Z");
});

test("sanitizeSession needs a known skill, one rated criterion and a sane time", () => {
  const now = Date.parse("2026-12-16T06:00:00Z");
  assert.equal(sanitizeSession({ skillId: "nope", scores: [1], at: "2026-12-16T05:00:00Z" }, now), null);
  assert.equal(sanitizeSession({ skillId: "sell", scores: [0, 0, 0, 0, 0], at: "2026-12-16T05:00:00Z" }, now), null);
  assert.equal(sanitizeSession({ skillId: "sell", scores: [2], at: "2027-06-01T00:00:00Z" }, now), null);
  const ok = sanitizeSession({ skillId: "sell", scores: [2, 9, "x", 4], note: " ดี ", at: "2026-12-16T05:00:00Z" }, now);
  assert.deepEqual(ok, { skillId: "sell", scores: [2, 0, 0, 4, 0], note: "ดี", at: "2026-12-16T05:00:00.000Z" });
});
