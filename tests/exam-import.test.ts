import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AI_RULES, lintPool, lintQuestion, type ExamQuestion } from "../lib/exam-bank.ts";
import { planImport, type ReviewedBank } from "../lib/exam-import.ts";
import { chainCorrect, snapshotQuestion } from "../lib/exam-run.ts";

const source = new URL("../lib/exam-pool-import-20261215.json", import.meta.url);
const form = { scene: "เหตุการณ์", ask: "คำถาม", c: ["a", "b", "c", "d"], write: "อธิบาย" };
const chain = { sourceId: "m", cat: "งานพื้นฐาน", a: 2, rubric: ["เกณฑ์"], forms: [form, { ...form, ask: "อีกแบบ" }] };
const base: ExamQuestion = {
  id: "m", cat: "งานพื้นฐาน", type: "mc", status: "use", seq: 1, topic: "", text: "โจทย์",
  choices: ["a", "b", "c", "d"], answer: 1, explain: "เดิม", note: "", by: "", updatedAt: ""
};
const essay: ExamQuestion = { ...base, id: "e", type: "essay", answer: -1, choices: [],
  variants: [{ text: "เก่า", choices: [], source: "old", at: "" }] };
const mc = { id: "m", checkNote: "ตรวจแล้ว", stems: ["one", "two", "three", "", "one "],
  right: ["yes", "ok", "sure"], wrong: [...Array.from({ length: 10 }, (_, i) => "wrong" + i), "ทุกข้อถูก", "yes"] };
const data = { version: "2026-12-15", mc: [mc, { ...mc, id: "missing" }], chains: [chain],
  essays: ["e", "m", "unknown"].map(id => ({ id, texts: ["เก่า", "ใหม่"], rubric: ["เสนอ"] })) };

test("preview skips missing and mismatched IDs, preserves essay grading and is repeatable", () => {
  const { summary, writes } = planImport([base, essay], data, "admin", "now");
  assert.deepEqual(summary, { total: 3, unknown: ["missing", "m", "unknown"], already: 0,
    active: 1, review: 0, dropped: 4, chains: 1, essays: 1 });
  assert.equal(base.pool, undefined);
  assert.equal(essay.variants?.length, 1);
  const q = writes.find(x => x.id === "e")!;
  assert.equal(q.explain, "เดิม");
  assert.equal(q.status, "use");
  assert.deepEqual(q.suggestedRubric, { status: "review", rubric: ["เสนอ"] });
  assert.deepEqual(q.variants?.map(v => v.text), ["เก่า", "ใหม่"]);
  assert.ok(writes.every(x => x.importVersion === data.version));
  const again = planImport(writes, data, "another", "later");
  assert.equal(again.summary.already, 3);
  assert.deepEqual(again.writes, []);
  assert.equal(planImport([{ ...base, id: data.chains[0].sourceId + "-chain" }], data, "", "").writes.length, 0);
});

test("pool drops lint failures before minimum check", () => {
  for (const n of [9, 10]) {
    const { writes } = planImport([base], { ...data, mc: [{ ...mc, wrong: mc.wrong.slice(0, n) }] }, "", "");
    const pool = writes[0].pool!;
    assert.deepEqual(lintPool(pool), []);
    assert.equal(pool.generatedBy, "import-2026-12-15");
    assert.equal(pool.checkNote, mc.checkNote);
    assert.equal(pool.status, n === 10 ? "active" : "review");
    assert.equal(pool.stems.length, 3);
  }
});

function checkChains(bank: ReviewedBank) {
  const { writes } = planImport([], bank, "", "");
  assert.equal(writes.length, bank.chains.length);
  for (const [i, q] of writes.entries()) {
    const item = bank.chains[i];
    assert.equal(q.id, item.sourceId + "-chain");
    assert.equal(q.status, "review");
    assert.equal(q.variants?.length, item.forms.length - 1);
    for (const [j, f] of item.forms.entries()) {
      const form: ExamQuestion = j ? { ...q, ...q.variants![j - 1] } : q;
      assert.deepEqual(lintQuestion(form), []);
      const snap = snapshotQuestion(form);
      assert.equal(snap.text, [f.scene, f.ask].join("\n"));
      assert.equal(snap.essayPrompt, f.write);
      assert.deepEqual(snap.choices, f.c);
      assert.equal(snap.explain, item.rubric.join("\n"));
      assert.ok(chainCorrect(snap, { choice: item.a, essay: "" }));
    }
  }
}

test("chains preserve choice order, writing prompt and grader key across forms", () => {
  checkChains(data);
  if (existsSync(source)) {
    const bank: ReviewedBank = JSON.parse(readFileSync(source, "utf8"));
    assert.deepEqual([bank.mc.length, bank.chains.length, bank.essays.length], [201, 52, 52]);
    checkChains(bank);
  }
});

test("AI_RULES includes the owner-confirmed shop facts from 15 December", () => {
  const lines = `
- สินค้าเสียหายจริง พนักงานทำเรื่องเปลี่ยน/คืนเองได้ แต่ต้องบันทึกทุกครั้ง (สินค้าสุ่ม/บ็อกซ์ที่ไม่เสียหายไม่รับคืนไม่รับเปลี่ยน)
- ตรวจเงินเข้าในแอป K SHOP ก่อนยืนยันออเดอร์หรือแพ็กของทุกครั้ง (ไม่ใช่แอปธนาคาร)
- POS ไม่รู้ว่าเงินเข้าเอง พนักงานกดบันทึกเองว่าจ่ายแล้วผ่านช่องทางไหน (ส่วนใหญ่ K SHOP หรือเงินสด) ไม่มีปุ่มอนุมัติด้วยตนเอง
- ควรใช้ QR ที่สร้างจากยอดบิล รูป QR ที่ลูกค้าแคปไว้ใช้ได้แต่ไม่แนะนำ
- ยกเลิกบิลที่จ่ายด้วย QR ระบบไม่คืนเงินให้ ต้องแจ้งหัวหน้าให้คืนเงินลูกค้า
- เศษสตางค์ใช้แยกยอดออนไลน์เท่านั้น ห้ามออกข้อสอบเรื่องเศษสตางค์หน้าร้าน
- นับเงินเปิด/ปิดกะ คนเดียวได้
- จองบ็อกซ์มีทั้งจ่ายเต็มและมัดจำแล้วแต่กรณี ห้ามฟันธงแบบเดียว
- พนักงานลงแข่ง Gym: รับของรางวัลจ่าย 170 บาท / ไม่รับของรางวัลเล่นฟรี
- ผู้เล่นค้างค่าสมัครอีเวนต์เริ่มเล่นไปก่อนได้ แล้วชำระภายหลัง
- เช็คราคาหลายช่องทาง ไม่ยึด POS อย่างเดียว
- สมาชิกเป็นแบบเสียเงิน จ่ายครั้งเดียว ตลอดชีพ
- ลูกค้าตำหนิร้านในโซเชียล พนักงานตอบเองได้ตามสถานการณ์ แต่ต้องรับผิดชอบสิ่งที่ตอบ
`.trim().split("\n");
  for (const line of lines) assert.ok(AI_RULES.split("\n").includes(line), line);
});
