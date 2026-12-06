import test from "node:test";
import assert from "node:assert/strict";
import { actionLabel, displayName, filterRows, normalizeAlert, normalizeRow, peopleIn } from "../lib/audit-log.ts";

test("displayName maps team emails to nicknames", () => {
  assert.equal(displayName("sin.sirisa@gmail.com"), "มุก");
  assert.equal(displayName("chawanut.cha@gmail.com"), "แชมป์");
  assert.equal(displayName("someone@else.com"), "someone");
  assert.equal(displayName(""), "ไม่ระบุตัวตน");
});

test("web row (uplevelguild.com) becomes a readable row", () => {
  const r = normalizeRow("a", {
    source: "uplevelguild.com", endpoint: "ma7-stack", verb: "receive", action: "ma7-stack:receive",
    admin: "nuslove2560@gmail.com", status: 200, ok: true, at: 1000, target: { phone: "0811111111" },
    request: { action: "receive", phone: "0811111111" }, page: "/ma7-stack"
  });
  assert.equal(r.source, "web");
  assert.equal(r.who, "ลีโอ");
  assert.equal(r.label, "Stack ซองจากยิม · มอบของ");
  assert.equal(r.target, "phone 0811111111");
  assert.equal(r.ok, true);
});

test("guild row keeps its own action and timestamp", () => {
  const r = normalizeRow("b", { action: "APPROVE_TOPUP", admin: "namenrw@gmail.com", details: "เติมเหรียญ 500", timestamp: { _seconds: 5 } });
  assert.equal(r.source, "guild");
  assert.equal(r.label, "อนุมัติเติมเหรียญ");
  assert.equal(r.at, 5000);
  assert.equal(r.who, "เนม");
  assert.equal(r.ok, true);
});

test("failed status means not ok", () => {
  assert.equal(normalizeRow("c", { endpoint: "money-in", status: 500, ok: false, at: 1 }).ok, false);
  assert.equal(normalizeRow("d", { endpoint: "money-in", status: 403, at: 1 }).ok, false);
});

test("unknown endpoint falls back to raw action", () => {
  assert.equal(actionLabel("new-thing", "x", "new-thing:x"), "new-thing:x");
});

test("filter by person, failures, text", () => {
  const rows = [
    normalizeRow("1", { endpoint: "money-in", admin: "a@x.com", status: 200, at: 1 }),
    normalizeRow("2", { endpoint: "money-in", admin: "b@x.com", status: 500, error: "boom", at: 2 }),
    normalizeRow("3", { endpoint: "ma7-stack", admin: "a@x.com", status: 400, error: "bad", at: 3 })
  ];
  assert.equal(filterRows(rows, { who: "a@x.com" }).length, 2);
  assert.equal(filterRows(rows, { only: "fail" }).length, 2);
  assert.equal(filterRows(rows, { q: "boom" }).length, 1);
  assert.deepEqual(peopleIn(rows).map((p) => [p.admin, p.count, p.fails]), [["a@x.com", 2, 1], ["b@x.com", 1, 1]]);
});

test("alert normalizes severity and lines", () => {
  const a = normalizeAlert("k", { severity: "fraud", title: "t", lines: ["x", "", "y"], who: "sin.sirisa@gmail.com", at: 9 });
  assert.deepEqual([a.severity, a.lines, a.who, a.seen], ["fraud", ["x", "y"], "มุก", false]);
});
