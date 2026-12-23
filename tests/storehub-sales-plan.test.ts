import test from "node:test";
import assert from "node:assert/strict";
import { CACHE_VERSION, FRESH_MS, SYNC_FRESH_MS, bkkDate, chunkDays, datesBetween, dayStartMs, daysToFetch, isFinalRead } from "../lib/storehub-sales-plan.ts";

const at = (iso: string) => Date.parse(iso);

test("datesBetween covers a Bangkok month exactly", () => {
  const dates = datesBetween(at("2026-11-30T17:00:00Z"), at("2026-12-31T17:00:00Z"));
  assert.equal(dates.length, 31);
  assert.equal(dates[0], "2026-12-01");
  assert.equal(dates[30], "2026-12-31");
});

test("bkkDate rolls over at 17:00 UTC", () => {
  assert.equal(bkkDate(at("2026-12-22T16:59:59Z")), "2026-12-22");
  assert.equal(bkkDate(at("2026-12-22T17:00:00Z")), "2026-12-23");
  assert.equal(dayStartMs("2026-12-23"), at("2026-12-22T17:00:00Z"));
});

test("a day is closed only when read 48 hours after it ended", () => {
  assert.equal(isFinalRead("2026-12-20", at("2026-12-22T16:59:00Z")), false);
  assert.equal(isFinalRead("2026-12-20", at("2026-12-22T17:00:00Z")), true);
});

test("daysToFetch skips future and closed days, refetches missing, old-version and stale open days", () => {
  const now = at("2026-12-23T05:00:00Z"); // 12:00 Bangkok, 23 Dec
  const dates = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];
  const stored = {
    "2026-12-19": { v: CACHE_VERSION, fetchedAt: now - 1000, final: true },
    "2026-12-20": { v: CACHE_VERSION - 1, fetchedAt: now - 1000, final: true },
    "2026-12-22": { v: CACHE_VERSION, fetchedAt: now - FRESH_MS + 1000, final: false },
    "2026-12-23": { v: CACHE_VERSION, fetchedAt: now - FRESH_MS, final: false }
  };
  assert.deepEqual(daysToFetch(dates, stored, now), ["2026-12-20", "2026-12-21", "2026-12-23"]);
});

test("chunkDays keeps runs consecutive and at most five days", () => {
  const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-09", "2026-12-10"];
  assert.deepEqual(chunkDays(dates), [
    ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"],
    ["2026-12-06"],
    ["2026-12-09", "2026-12-10"]
  ]);
});

test("the cron's shorter limit refetches an open day a page would still reuse", () => {
  const now = at("2026-12-23T05:00:00Z");
  const stored = { "2026-12-23": { v: CACHE_VERSION, fetchedAt: now - SYNC_FRESH_MS, final: false } };
  assert.deepEqual(daysToFetch(["2026-12-23"], stored, now), []);
  assert.deepEqual(daysToFetch(["2026-12-23"], stored, now, SYNC_FRESH_MS), ["2026-12-23"]);
});
