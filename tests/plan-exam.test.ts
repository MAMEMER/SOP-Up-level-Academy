import assert from "node:assert/strict";
import test from "node:test";
import { buildPlanExam, sanitizePlanSubmission, sanitizeStaffAnswers, toStaffPlan, type PxTransaction } from "../lib/plan-exam.ts";

const NOW = Date.parse("2026-12-16T07:00:00Z");
const DAY = 24 * 3600 * 1000;
const sale = (productId: string, quantity: number, daysAgo: number): PxTransaction => ({ transactionTime: new Date(NOW - daysAgo * DAY).toISOString(), transactionType: "Sale", items: [{ productId, quantity }] });

test("order sheet: forecast 4 weeks + 1 week buffer − stock, flags zero-stock-but-selling and overstock", () => {
  const products = [
    { id: "w", name: "Water", category: "Drink", unitPrice: 9.35 },
    { id: "o", name: "Oishi", category: "Drink", unitPrice: 23.36 },
    { id: "z", name: "Coke Zero", category: "Drink", unitPrice: 18.69 },
    { id: "e", name: "Event fee", category: "Event", unitPrice: 100 }
  ];
  const inventory = [{ productId: "w", quantityOnHand: 35 }, { productId: "o", quantityOnHand: 0 }, { productId: "z", quantityOnHand: 60 }, { productId: "e", quantityOnHand: 0 }];
  const tx = [sale("w", 10, 1), sale("w", 10, 8), sale("w", 10, 15), sale("w", 10, 22), sale("o", 4, 2), sale("o", 4, 9), sale("z", 7, 3), sale("e", 50, 1), { ...sale("w", 99, 1), isCancelled: true }];
  const exam = buildPlanExam(products, inventory, tx, NOW);
  const w = exam.order.find((o) => o.id === "w")!;
  assert.deepEqual([w.avg, w.forecast, w.safety, w.order, w.price], [10, 40, 10, 15, 10]);
  assert.match(exam.order.find((o) => o.id === "o")!.notes[0], /กับดัก/);
  assert.equal(exam.order.find((o) => o.id === "z")!.order, 0);
  assert.ok(!exam.order.some((o) => o.id === "e"));
  assert.equal(exam.count.find((c) => c.id === "o")?.kind, "zero-selling");
});

test("saved submission keeps the exam snapshot and only real answers", () => {
  const clean = sanitizePlanSubmission({
    exam: { generatedAt: "2026-12-16T07:00:00.000Z", order: [{ id: "w", name: "Water", weeks: [1, 2, 3, 4, 5], stock: 35, order: 15, notes: ["x"] }], count: [{ id: "o", name: "Oishi", stock: 0, kind: "hack" }] },
    answers: { "o:w": "สั่ง 15", "c:o": "นับได้ 12", "c:o2": "  ", "x:bad": "no" }
  });
  assert.ok(clean);
  assert.deepEqual(clean.exam.order[0].weeks, [1, 2, 3, 4]);
  assert.equal(clean.exam.count[0].kind, "normal");
  assert.deepEqual(clean.answers, { "o:w": "สั่ง 15", "c:o": "นับได้ 12" });
  assert.equal(sanitizePlanSubmission({ exam: { generatedAt: "nope", order: [], count: [] } }), null);
});

test("staff copy hides the key; staff answers only for questions in the exam", () => {
  const exam = { generatedAt: "2026-12-16T07:00:00.000Z", order: [{ id: "w", name: "Water", price: 10, weeks: [1, 2, 3, 4], prev4: 0, stock: 35, avg: 2.5, forecast: 10, safety: 3, order: 0, notes: ["กับดัก"] }], count: [{ id: "o", name: "Oishi", stock: 0, sold4: 17, sold8: 46, kind: "zero-selling" as const, hint: "รับของไม่ลงระบบ" }] };
  const staff = toStaffPlan(exam);
  assert.deepEqual(Object.keys(staff.order[0]).sort(), ["id", "name", "price", "stock", "weeks"]);
  assert.deepEqual(staff.count[0], { id: "o", name: "Oishi" });
  assert.ok(!JSON.stringify(staff).includes("กับดัก"));
  assert.deepEqual(sanitizeStaffAnswers({ "o:w": "สั่ง 5", "c:o": "12", "c:zz": "x", "o:w2": "y" }, exam), { "o:w": "สั่ง 5", "c:o": "12" });
});

test("per-staff seeds give different items; same seed is repeatable", () => {
  const products = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, category: "Snack", unitPrice: 10 }));
  const inventory = products.map((p, i) => ({ productId: p.id, quantityOnHand: i % 9 === 0 ? -i : i % 7 === 0 ? 0 : 20 + i }));
  const tx = products.flatMap((p, i) => [sale(p.id, 3 + (i % 5), 2), sale(p.id, 2 + (i % 3), 9)]);
  const a = buildPlanExam(products, inventory, tx, NOW, "UP-008:1");
  const b = buildPlanExam(products, inventory, tx, NOW, "UP-003:1");
  assert.equal(a.count.length, 10);
  assert.equal(a.order.length, 10);
  assert.notDeepEqual(a.count.map((c) => c.id).sort(), b.count.map((c) => c.id).sort());
  assert.deepEqual(buildPlanExam(products, inventory, tx, NOW, "UP-008:1"), a);
});
