import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchAssignedWorkFeed } from "../lib/assigned-work-feed.ts";
import { fetchAssignedWorkRecords } from "../lib/performance-service-records.ts";
import { sharePending } from "../lib/share-pending.ts";

test("home REST fallback queries the work date and preserves legacy statuses and handoffs", async (t) => {
  const previous = process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_PROJECT_ID;
  t.after(() => {
    if (previous !== undefined) process.env.FIREBASE_PROJECT_ID = previous;
  });
  const queries: Record<string, Record<string, string>> = {};
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { structuredQuery: query } = JSON.parse(String(init.body));
    const name = query.from[0].collectionId;
    const fields: Record<string, string> = {};
    for (const { fieldFilter } of query.where.compositeFilter?.filters ?? [query.where]) {
      fields[fieldFilter.field.fieldPath] = fieldFilter.value.stringValue;
    }
    queries[name] = fields;
    return Response.json([{ document: { fields: { status: { stringValue: "on_time" } } } }, { readTime: "end" }]);
  });
  const workDate = "2026-12-22";
  const [record] = await fetchAssignedWorkRecords(workDate);
  assert.equal(record.status, "completed");
  await fetchAssignedWorkFeed("bangkae", workDate, "A");
  assert.deepEqual(queries, {
    sop_assigned_records: { workDate },
    work_assignments: { branch: "bangkae", workDate, staffCode: "A" },
    work_handoffs: { branch: "bangkae", workDate }
  });
});

test("concurrent identical home reads share only until success or failure", async () => {
  let calls = 0;
  const read = sharePending(async (branch: string, staff: string) => {
    calls++;
    if (staff === "bad") throw new Error("offline");
    return branch + staff;
  });
  const first = read("a", "b");
  assert.equal(read("a", "b"), first);
  await Promise.all([first, read("a", "c"), read("b", "b")]);
  assert.equal(calls, 3);
  await read("a", "b");
  assert.equal(calls, 4);
  await assert.rejects(read("a", "bad"));
  await assert.rejects(read("a", "bad"));
  assert.equal(calls, 6);
});
