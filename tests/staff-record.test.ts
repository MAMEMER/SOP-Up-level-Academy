import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultPassRules, type ExamAttempt, type ExamSet, type SetQuestion } from "../lib/exam-run.ts";
import { examHistoryRows, examSummary, mistakeRows, recentPeriods, taskReviewRows } from "../lib/staff-record.ts";
import type { MistakeRecord } from "../lib/mistake-log.ts";
import type { WorkProject } from "../lib/work-projects.ts";

const q = (qid: string): SetQuestion => ({ qid, cat: "ทั่วไป", type: "mc", text: qid, choices: ["a", "b"], answer: 0, explain: "" }) as unknown as SetQuestion;
const set = (id: string): ExamSet => ({ id, title: `ชุด ${id}`, durationMin: 60, openFrom: "", openUntil: "", assignAll: true, assignees: [], questions: [q("m0"), q("m1")], status: "open", released: false, createdBy: "", createdAt: "", updatedAt: "" });
const attempt = (over: Partial<ExamAttempt>): ExamAttempt => ({
  id: "a", setId: "s1", staffCode: "Boom", email: "", startedAt: "2026-12-02T00:00:00.000Z", deadlineAt: "2026-12-02T01:00:00.000Z", order: ["m0", "m1"],
  answers: {}, savedAt: "", rev: 0, answerRev: {}, submittedAt: null, submitMode: null, grades: {}, gradedBy: "", gradedAt: null, gradeRev: 0, ...over
});
const now = Date.parse("2026-12-20T00:00:00.000Z");

test("ประวัติสอบ: ทุกรอบของคนนี้ ใหม่สุดก่อน ไม่ปนคนอื่น", () => {
  const rows = examHistoryRows([set("s1"), set("s2")], [
    attempt({ id: "r1", answers: { m0: 0, m1: 1 }, submittedAt: "2026-12-02T00:30:00.000Z" }),
    attempt({ id: "r2", startedAt: "2026-12-05T00:00:00.000Z", deadlineAt: "2026-12-05T01:00:00.000Z", answers: { m0: 0, m1: 0 }, submittedAt: "2026-12-05T00:20:00.000Z" }),
    attempt({ id: "x", setId: "s2", staffCode: "Leo", answers: { m0: 0, m1: 0 }, submittedAt: "2026-12-06T00:20:00.000Z" }),
    attempt({ id: "gone", setId: "deleted", submittedAt: "2026-12-07T00:20:00.000Z" })
  ], defaultPassRules(), "Boom", now);
  assert.deepEqual(rows.map((r) => [r.attemptId, r.round, r.rounds, r.result?.overall.percent]), [["r2", 2, 2, 100], ["r1", 1, 2, 50]]);
  assert.match(rows[0].href, /^\/admin\/exam-sets\/s1\?staff=Boom&round=r2$/);
  const sum = examSummary(rows);
  assert.deepEqual([sum.taken, sum.graded, sum.latest, sum.best, sum.average], [2, 2, 100, 100, 75]);
});

test("ประวัติสอบ: รอบที่ยังทำอยู่ไม่มีคะแนน และไม่นับในสรุป", () => {
  const rows = examHistoryRows([set("s1")], [attempt({ id: "live", startedAt: "2026-12-19T23:50:00.000Z", deadlineAt: "2026-12-20T00:50:00.000Z" })], defaultPassRules(), "Boom", now);
  assert.equal(rows[0].state, "in_progress");
  assert.equal(rows[0].result, null);
  assert.deepEqual(examSummary(rows), { taken: 0, graded: 0, passed: 0, latest: null, best: null, average: null });
});

test("บันทึกความผิด: เฉพาะของคนนี้ + สถานะยกเลิกไม่หัก", () => {
  const base = { branch: "bangkae", taskCode: "1.1.1", level: "negligent", note: "", recordedBy: "o@x", createdAt: "2026-12-01T00:00:00.000Z" } as const;
  const records = [
    { ...base, id: "1", staffCode: "Boom", date: "2026-12-01" },
    { ...base, id: "2", staffCode: "Boom", date: "2026-12-03", decision: { result: "voided", by: "o@x", at: "" } },
    { ...base, id: "3", staffCode: "Leo", date: "2026-12-04" }
  ] as MistakeRecord[];
  const rows = mistakeRows(records, "Boom");
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [["2", "voided"], ["1", "recorded"]]);
  assert.equal(rows[0].points, 0);
});

test("ผลตรวจงานที่มอบหมาย: เฉพาะรายการของคนนี้", () => {
  const project = { id: "p1", title: "จัดตู้", startDate: "2026-12-01", reviews: [
    { id: "a", assignee: "Boom", outcome: "late", points: -3, daysLate: 3, confirmedBy: "o@x", confirmedAt: "2026-12-10T00:00:00.000Z" },
    { id: "b", assignee: "Leo", outcome: "ontime_pass", points: 0, daysLate: 0, confirmedBy: "o@x", confirmedAt: "2026-12-11T00:00:00.000Z" }
  ] } as unknown as WorkProject;
  assert.deepEqual(taskReviewRows([project, { id: "p2", title: "x", startDate: "2026-12-01" } as WorkProject], "Boom").map((r) => [r.title, r.points, r.month]), [["จัดตู้", -3, "2026-12"]]);
});

test("เดือนล่าสุดข้ามปี", () => {
  assert.deepEqual(recentPeriods("2027-01", 3), ["2027-01", "2026-12", "2026-11"]);
});

import { autoSystemAnswers, fillEmptySystem, type AutoInput } from "../lib/staff-eval-auto.ts";

const clean: AutoInput = {
  hasShift: true, attendance: [], checklist: { submittedTopics: 100, submittedDays: 20, lateTopics: 0, missingDays: 0, lines: [] },
  stock: { total: 0, bad: [] }, work: { total: 0, late: [] }, service: { complaints: [], praise: true }
};

test("ผลงานจากระบบ: เดือนที่สะอาดได้ช่องดีสุด ข้อที่ไม่มีงานเป็น na", () => {
  const a = autoSystemAnswers(clean);
  assert.deepEqual([a.att.value, a.chk.value, a.stock.value, a.work.value, a.svc.value, a.online.value, a.event.value], [0, 0, "na", "na", 0, null, null]);
});

test("ผลงานจากระบบ: นับครั้งสาย / % เช็คลิสต์ / งานช้า / ร้องเรียน ลงช่องถูก", () => {
  const a = autoSystemAnswers({
    hasShift: true,
    attendance: [{ detail: "สาย 3 ธ.ค.", count: 2 }, { detail: "สาย 9 ธ.ค." }],
    checklist: { submittedTopics: 90, submittedDays: 18, lateTopics: 4, missingDays: 2, lines: ["ขาด 2 วัน"] },
    stock: { total: 4, bad: ["a", "b"] },
    work: { total: 5, late: ["งาน ก"] },
    service: { complaints: [{ severe: true, note: "x", count: 1 }], praise: false }
  });
  // เช็คลิสต์: (90-4) / (90 + 2×5) = 86%
  assert.deepEqual([a.att.value, a.chk.value, a.stock.value, a.work.value, a.svc.value], [2, 3, 2, 2, 3]);
  assert.match(a.chk.detail, /86%/);
});

test("ผลงานจากระบบ: ไม่มีกะ = ไม่เดาคะแนน", () => {
  const a = autoSystemAnswers({ ...clean, hasShift: false });
  assert.ok(Object.values(a).every((x) => x.value === null));
});

test("เติมเฉพาะช่องว่าง ไม่ทับที่กดไว้", () => {
  const a = autoSystemAnswers(clean);
  const { next, filled } = fillEmptySystem({ att: 3, chk: null } as Record<string, number | "na" | null>, a, ["att", "chk", "stock", "online"]);
  assert.deepEqual([next.att, next.chk, next.stock, next.online, filled], [3, 0, "na", undefined, 2]);
});

test("ช่องที่ระบบเติมเองตามตัวเลขใหม่ ช่องที่คนกดทับแล้วไม่ตาม", () => {
  const late = autoSystemAnswers({ ...clean, attendance: [{ detail: "สาย", count: 2 }] });
  const stale = fillEmptySystem({ att: 0, chk: 2 } as Record<string, number | "na" | null>, late, ["att", "chk"], { att: 0, chk: 0 });
  assert.deepEqual([stale.next.att, stale.next.chk, stale.marks.att], [2, 2, 2]);
});

import { evalPositionFor } from "../lib/staff-eval-criteria.ts";
test("ใบประเมินเลือกตามตำแหน่ง ไม่ใช่แบบการจ้าง (Townhall 23 พ.ย.)", () => {
  assert.equal(evalPositionFor("temporary", "full_time"), "pt");
  assert.equal(evalPositionFor("regular", "part_time"), "ft");
  assert.equal(evalPositionFor("branch_manager", "part_time"), "ft");
  assert.equal(evalPositionFor(undefined, "full_time"), "ft");
});

import { personSales } from "../lib/sales-breakdown.ts";
test("แตกยอดขาย: เป้า = รวมเป้าต่อกะตามสาขา + วันธรรมดา/เสาร์อาทิตย์ · ยอดแยกรายวันพร้อมสินค้า", () => {
  const out = personSales({
    code: "A", period: "2026-12",
    shifts: [{ staffCode: "A", workDate: "2026-12-01", branch: "bangkae" }, { staffCode: "A", workDate: "2026-12-05", branch: "bangkae" }, { staffCode: "A", workDate: "2026-12-06", branch: "senafest" }, { staffCode: "B", workDate: "2026-12-01", branch: "bangkae" }],
    rows: [
      { staffCode: "A", branch: "bangkae", workDate: "2026-12-01", amount: 300, items: [{ name: "ซอง", quantity: 2, amount: 300 }] },
      { staffCode: "A", branch: "bangkae", workDate: "2026-12-01", amount: 150, items: [{ name: "ซอง", quantity: 1, amount: 150 }] },
      { staffCode: "B", branch: "bangkae", workDate: "2026-12-01", amount: 999, items: [] },
      { branch: "bangkae", workDate: "2026-12-02", amount: 50, items: [] },
      { staffCode: "A", branch: "bangkae", workDate: "2026-11-30", amount: 70, items: [] }
    ],
    buckets: { "bangkae:weekday": { sales: 0, shifts: 10, target: 1000 }, "bangkae:weekend": { sales: 0, shifts: 4, target: 2500 }, "senafest:weekend": { sales: 0, shifts: 4, target: 800 } }
  });
  assert.deepEqual([out.target, out.sold, out.shifts], [4300, 450, 3]);
  assert.deepEqual(out.days.map((d) => [d.date, d.amount, d.bills]), [["2026-12-06", 0, 0], ["2026-12-05", 0, 0], ["2026-12-01", 450, 2]]);
  assert.deepEqual(out.days[2].items, [{ name: "ซอง", quantity: 3, amount: 450 }]);
});
test("แตกยอดขาย: ยอดที่ไม่ระบุคนขาย (code null) + เป้าไม่มีถ้าสาขายังไม่มีประวัติ", () => {
  const rows = [{ branch: "bangkae", workDate: "2026-12-02", amount: 50, items: [] }, { staffCode: "A", branch: "bangkae", workDate: "2026-12-02", amount: 10, items: [] }];
  assert.equal(personSales({ code: null, period: "2026-12", shifts: [], rows, buckets: {} }).sold, 50);
  assert.equal(personSales({ code: "A", period: "2026-12", shifts: [{ staffCode: "A", workDate: "2026-12-02", branch: "x" }], rows, buckets: {} }).target, null);
});

test("แตกยอดขาย: กะที่ยังมาไม่ถึงไม่ขึ้นเป็นวันไม่มียอด แต่ยังนับในเป้า", () => {
  const out = personSales({ code: "A", period: "2026-12", today: "2026-12-10", shifts: [{ staffCode: "A", workDate: "2026-12-09", branch: "b" }, { staffCode: "A", workDate: "2026-12-20", branch: "b" }], rows: [], buckets: { "b:weekday": { sales: 0, shifts: 1, target: 100 }, "b:weekend": { sales: 0, shifts: 1, target: 100 } } });
  assert.deepEqual([out.days.map((d) => d.date), out.shifts, out.target], [["2026-12-09"], 2, 200]);
});

import { salesTargets } from "../lib/kpi-v2-sales.ts";
test("เป้ายอดแตกจากเป้าร้าน: หารจำนวนกะทั้งร้าน กะเยอะเป้าเยอะ รวมเท่าเป้าร้าน", () => {
  const shifts = [
    { staffCode: "A", workDate: "2026-12-01", branch: "bangkae" }, { staffCode: "A", workDate: "2026-12-05", branch: "senafest" }, { staffCode: "A", workDate: "2026-12-06", branch: "senafest" },
    { staffCode: "B", workDate: "2026-12-01", branch: "senafest" }, { staffCode: "B", workDate: "2026-11-20", branch: "senafest" }
  ];
  const out = salesTargets(shifts, [], "2026-12", 10, 120000);
  assert.deepEqual([out.people.A.target, out.people.B.target, out.store?.shifts, out.store?.perShift], [90000, 30000, 4, 30000]);
  assert.equal(out.buckets["bangkae:weekday"].target, 30000);
  assert.equal(salesTargets(shifts, [], "2026-12", 10).store, undefined);
  assert.equal(personSales({ code: "A", period: "2026-12", shifts, rows: [], buckets: out.buckets, store: out.store }).target, 90000);
});

import { applySplits, shiftRoster, validateSplit } from "../lib/sales-breakdown.ts";
test("แบ่งยอดบิล: แบ่งเท่ากันทุกคนที่เลือก ยอดร้านรวมไม่เปลี่ยน บิลอื่นไม่โดน", () => {
  const rows = [
    { staffCode: "A", branch: "b", workDate: "2026-12-01", amount: 900, storeRevenue: 1000, openPrice: 0, refId: "r1", time: "14:00", items: [{ name: "กล่อง", quantity: 1, amount: 900 }] },
    { staffCode: "A", branch: "b", workDate: "2026-12-01", amount: 100, storeRevenue: 100, refId: "r2", items: [] }
  ];
  const out = applySplits(rows, new Map([["r1", ["A", "B", "C"]], ["r2", ["B"]]]));
  assert.deepEqual(out.map((r) => [r.staffCode, r.amount, r.storeRevenue]), [["A", 300, 1000], ["B", 300, 0], ["C", 300, 0], ["A", 100, 100]]);
  const b = personSales({ code: "B", period: "2026-12", shifts: [{ staffCode: "B", workDate: "2026-12-01", branch: "b" }], rows: out, buckets: {} });
  assert.deepEqual([b.sold, b.days[0].billList[0].full, b.days[0].billList[0].owner, b.days[0].billList[0].members], [300, 900, "A", ["A", "B", "C"]]);
});
test("แบ่งยอดบิล: เฉพาะเจ้าของบิล (หรือแอดมิน) และเฉพาะคนที่เข้ากะวันนั้น", () => {
  const base = { owner: "A", onShift: ["A", "B"] };
  assert.deepEqual(validateSplit({ ...base, actor: "A", isAdmin: false, members: ["A", "B"] }), { ok: true, members: ["A", "B"] });
  assert.deepEqual(validateSplit({ ...base, actor: "A", isAdmin: false, members: [] }), { ok: true, members: [] });
  assert.equal(validateSplit({ ...base, actor: "B", isAdmin: false, members: ["A", "B"] }).ok, false);
  assert.equal(validateSplit({ ...base, actor: "B", isAdmin: true, members: ["B"] }).ok, true);
  assert.equal(validateSplit({ ...base, actor: "A", isAdmin: false, members: ["A", "Z"] }).ok, false);
  assert.equal(validateSplit({ owner: undefined, actor: "A", isAdmin: true, members: ["A"], onShift: ["A"] }).ok, false);
  assert.deepEqual(shiftRoster([{ staffCode: "A", workDate: "2026-12-01", branch: "b" }, { staffCode: "B", workDate: "2026-12-01", branch: "b" }, { staffCode: "C", workDate: "2026-11-30", branch: "b" }], "2026-12"), { "2026-12-01:b": ["A", "B"] });
});
