import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewRows, maskPhones, pickGoldPhotoProject, reviewSummary } from "../lib/gold-photo-review.ts";
import type { TargetRecord } from "../lib/work-targets.ts";

const targets = [
  { key: "0811111111", label: "RadonZ", sub: "Gold", phone: "0811111111" },
  { key: "0822222222", label: "Babe", sub: "Legend", phone: "0822222222" },
  { key: "0833333333", label: "Ping", sub: "Legend", phone: "0833333333" },
  { key: "0844444444", label: "Nut", sub: "Gold", phone: "0844444444" }
];
const rec = (key: string, status: TargetRecord["status"], images: string[] = [], note = ""): TargetRecord => ({
  projectId: "p", key, status, images, note, by: "UP-003", at: "2026-12-09T07:15:05.002Z"
});
const name = (c: string) => (c === "UP-003" ? "Boom" : c);

test("summary splits the 4 statuses and counts each customer once", () => {
  const records = {
    "0811111111": rec("0811111111", "got", ["https://x/1.jpg"]),
    "0822222222": rec("0822222222", "contacted"),
    "0833333333": rec("0833333333", "declined")
  };
  assert.deepEqual(reviewSummary(targets, records), { total: 4, got: 1, contacted: 1, declined: 1, todo: 1 });
});

test("rows never carry the phone number or the phone-based key", () => {
  const records = { "0811111111": rec("0811111111", "contacted", [], "โทร 081-234-5678 แล้ว") };
  const rows = buildReviewRows(targets, records, name);
  const json = JSON.stringify(rows);
  for (const t of targets) {
    assert.ok(!json.includes(t.key), "key leaked: " + t.key);
    assert.ok(!json.includes(t.phone || "x"), "phone leaked");
  }
  assert.ok(!json.includes("081-234-5678"));
  assert.equal(rows[0].note, "โทร xxx-xxx-5678 แล้ว");
});

test("row shows status, admin name, time and photos", () => {
  const rows = buildReviewRows(targets, { "0822222222": rec("0822222222", "got", ["https://x/a.jpg", "https://x/b.jpg"]) }, name);
  assert.equal(rows[1].status, "got");
  assert.equal(rows[1].statusLabel, "ได้รูปแล้ว");
  assert.equal(rows[1].admin, "Boom");
  assert.equal(rows[1].images.length, 2);
  assert.equal(rows[3].status, "todo");
  assert.equal(rows[3].admin, "");
});

test("non-https image urls are dropped", () => {
  const rows = buildReviewRows(targets, { "0811111111": rec("0811111111", "got", ["javascript:alert(1)", "https://x/a.jpg"]) }, name);
  assert.deepEqual(rows[0].images, ["https://x/a.jpg"]);
});

test("maskPhones leaves short digit runs alone", () => {
  assert.equal(maskPhones("Gold III รีเบิร์ธ 2"), "Gold III รีเบิร์ธ 2");
});

test("picks the active Gold+ task with a customer list, newest first", () => {
  const projects = [
    { id: "a", title: "ทักลูกค้า Gold+ (ทีมเสนา)", status: "cancelled", createdAt: "2026-12-09T05:00:00Z", targets: [{}] },
    { id: "b", title: "ทักลูกค้า Gold+ (2 สาขา)", status: "active", createdAt: "2026-12-09T05:09:00Z", targets: [{}] },
    { id: "c", title: "งานอื่น", status: "active", createdAt: "2026-12-10T00:00:00Z", targets: [{}] }
  ];
  assert.equal(pickGoldPhotoProject(projects)?.id, "b");
  assert.equal(pickGoldPhotoProject([]), null);
});
