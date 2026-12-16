import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChoicePool, ExamQuestion, QuestionVariant } from "../lib/exam-bank.ts";
import { drawAttempt } from "../lib/exam-run.ts";
import { checkImportedVariants, drawableVariant, pendingVariantChecks, variantCheckCount } from "../lib/exam-variant-check.ts";

const base = (id: string, type: "mc" | "essay" | "chain", variants: QuestionVariant[] = []): ExamQuestion => ({
  id, cat: "งานพื้นฐาน", type, topic: "", status: "use", seq: 0, note: "", by: "", updatedAt: "v1",
  text: type === "mc" ? "ข้อจริง" : "ลูกค้าเอาการ์ดมาขาย ต้องทำอย่างไร",
  choices: type === "essay" ? [] : ["a", "b", "c", "d"], answer: type === "essay" ? -1 : 2,
  ...(type === "chain" ? { essayPrompt: "อธิบายเหตุผล" } : {}),
  explain: "1) ตรวจสภาพการ์ด (5 คะแนน)\n2) เช็คราคาซื้อ (5 คะแนน)", variants
});
const imported = (text: string, extra: Partial<QuestionVariant> = {}): QuestionVariant =>
  ({ text, choices: [], source: "import-2026-12-15", at: "2026-12-15", ...extra });
const generated: QuestionVariant = { text: "ลูกค้านำการ์ดมาขายให้ร้าน ควรทำอะไรบ้าง", choices: [], source: "claude-sonnet-5-5", at: "x" };
const wrong = imported("วันเสาร์คนเยอะ มีคิว ห้องเก็บของ และของไม่อยู่ในระบบ จะจัดลำดับงานอย่างไร");
const same = imported("มีลูกค้าถือการ์ดมาเสนอขาย พนักงานควรทำอะไร");

const essayDraw = (q: ExamQuestion, seed: string) =>
  drawAttempt({ questions: [], plan: [{ cat: q.cat, mc: 0, essay: q.type === "essay" ? 1 : 0, chain: q.type === "chain" ? 1 : 0 }] }, [q], seed)![0];

test("unverified imported variants are never drawn; verified and generator variants are", () => {
  for (const type of ["essay", "chain"] as const) {
    const q = base("e1", type, [wrong, { ...same, verified: true }, generated].map(v => type === "chain" ? { ...v, choices: ["A", "B", "C", "D"], essayPrompt: "ทำไม" } : v));
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(essayDraw(q, String(i)).text);
    assert.ok(!seen.has(wrong.text), type);
    assert.deepEqual([...seen].sort(), [q.text, same.text, generated.text].sort(), type);
  }
  assert.equal(drawableVariant(wrong), false);
  assert.equal(drawableVariant({ ...wrong, verified: true }), true);
  assert.equal(drawableVariant(generated), true);
});

test("verification removes mismatched variants into an audit list and marks the rest verified", async () => {
  const q = base("e1", "essay", [generated, wrong, same]);
  let calls = 0, prompt = "";
  const ask = async (p: string) => { calls++; prompt = p; return { mismatch: [0] }; };
  const { question, removed } = await checkImportedVariants(q, ask, "now");
  assert.equal(calls, 1);
  assert.ok(prompt.includes(q.explain.split("\n")[0]) && prompt.includes(q.text));
  assert.ok(prompt.includes("[0]") && prompt.includes("[1]") && !prompt.includes(generated.text));
  assert.equal(removed, 1);
  assert.deepEqual(question.variants!.map(v => v.text), [generated.text, same.text]);
  assert.equal(question.variants![0].verified, undefined);
  assert.equal(question.variants![1].verified, true);
  assert.equal(question.removedVariants![0].text, wrong.text);
  assert.equal(question.removedVariants![0].removedAt, "now");
  for (let i = 0; i < 50; i++) assert.notEqual(essayDraw(question, String(i)).text, wrong.text);
});

test("verification is idempotent and resumable", async () => {
  const bank = [base("a", "essay", [wrong, same]), base("b", "chain", [{ ...same, choices: ["A", "B", "C", "D"] }]),
    base("c", "essay", [generated]), base("d", "mc", [imported("x", { choices: ["1", "2", "3", "4"] })])];
  assert.deepEqual(variantCheckCount(bank), { questions: 2, variants: 3 });
  assert.deepEqual(pendingVariantChecks(bank, "a").map(q => q.id), ["b"]);
  let calls = 0;
  const ask = async () => { calls++; return { mismatch: [] }; };
  const first = await checkImportedVariants(bank[0], ask, "t1");
  const again = await checkImportedVariants(first.question, ask, "t2");
  assert.equal(calls, 1);
  assert.equal(again.question, first.question);
  assert.equal(again.removed, 0);
  const after = [first.question, ...bank.slice(1)];
  assert.deepEqual(pendingVariantChecks(after).map(q => q.id), ["b"]);
});

test("a bad AI reply throws and leaves the question pending", async () => {
  const q = base("e1", "essay", [wrong]);
  for (const reply of [{}, { mismatch: [5] }, { mismatch: ["0"] }]) {
    await assert.rejects(checkImportedVariants(q, async () => reply, "now"));
  }
  assert.equal(pendingVariantChecks([q]).length, 1);
});

test("an active choice pool fully replaces the live MC wording, never mixing with it", () => {
  const items = (p: string, n: number) => Array.from({ length: n }, (_, i) => p + i);
  const pool: ChoicePool = { stems: items("ถาม", 5), right: items("จริง", 5), wrong: items("ลวง", 20), status: "active", generatedBy: "import-2026-12-15", generatedAt: "x" };
  const q = { ...base("m1", "mc", [{ text: "แบบอื่น", choices: ["p", "q", "r", "s"], source: "claude", at: "x" }]), pool };
  for (let i = 0; i < 50; i++) {
    const row = drawAttempt({ questions: [], plan: [{ cat: q.cat, mc: 1, essay: 0 }] }, [q], String(i))![0];
    assert.ok(pool.stems.includes(row.text));
    assert.ok(row.choices.every(c => [...pool.right, ...pool.wrong].includes(c)));
    assert.ok(pool.right.includes(row.choices[row.answer]));
  }
});
