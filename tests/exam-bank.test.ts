import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAiPrompt, exportText, parseAiReply, sanitizeBody, splitEssay, type QuestionBody } from "../lib/exam-bank.ts";
import { readFileSync } from "node:fs";
const examBankSeed = JSON.parse(readFileSync(new URL("../lib/exam-bank-seed.json", import.meta.url), "utf8")) as (QuestionBody & { id: string })[];

const base: QuestionBody = { cat: "งานพื้นฐาน", type: "mc", topic: "", text: "ถาม", choices: ["ก", "ข", "ค", "ง"], answer: 1, explain: "" };

test("sanitizeBody keeps the answer on the same choice when blanks are dropped", () => {
  const res = sanitizeBody({ ...base, choices: ["", "ถูก", "", "ผิด"], answer: 1 });
  assert.ok(res.ok);
  if (res.ok) {
    assert.deepEqual(res.body.choices, ["ถูก", "ผิด"]);
    assert.equal(res.body.answer, 0);
  }
});

test("sanitizeBody refuses a multiple-choice question with no correct answer or an unknown category", () => {
  assert.equal(sanitizeBody({ ...base, answer: -1 }).ok, false);
  assert.equal(sanitizeBody({ ...base, cat: "ไม่มีหมวดนี้" }).ok, false);
  assert.equal(sanitizeBody({ ...base, text: "  " }).ok, false);
});

test("essay questions drop choices", () => {
  const res = sanitizeBody({ ...base, type: "essay", choices: ["x", "y"], answer: 0 });
  assert.ok(res.ok && res.body.choices.length === 0 && res.body.answer === -1);
});

test("parseAiReply pulls JSON out of extra text and keeps the base category/type", () => {
  const reply = 'นี่คือข้อใหม่\n{"text":"ใหม่","choices":["a","b","c","d"],"answer":2,"explain":"เพราะ"}';
  const res = parseAiReply(reply, base);
  assert.ok(res.ok);
  if (res.ok) {
    assert.equal(res.body.cat, base.cat);
    assert.equal(res.body.answer, 2);
  }
  assert.equal(parseAiReply("ไม่มี json", base).ok, false);
  assert.equal(parseAiReply('{"text":"x","choices":["a","b"],"answer":5}', base).ok, false);
});

test("AI prompt carries the membership rule and the user's hint", () => {
  const p = buildAiPrompt("simple", base, "สั้นลง");
  assert.match(p, /สมาชิกของร้านเป็นแบบชำระเงิน/);
  assert.match(p, /สั้นลง/);
});

test("seed: 257 questions, unique ids, every one passes sanitize", () => {
  assert.equal(examBankSeed.length, 257);
  assert.equal(new Set(examBankSeed.map((q) => q.id)).size, 257);
  for (const q of examBankSeed) assert.ok(sanitizeBody(q).ok, `${q.id} ${q.text}`);
});

test("exportText marks the right answer", () => {
  assert.match(exportText([base]), /ข\. ข {2}\[ถูก\]/);
});

test("parseAiReply accepts a tool-call object and an essay rubric with raw line breaks", () => {
  const essay: QuestionBody = { cat: "งานพื้นฐาน", type: "essay", topic: "", text: "x", choices: [], answer: -1, explain: "" };
  const fromTool = parseAiReply({ text: "สถานการณ์", choices: [], answer: -1, explain: "1) ก (3 คะแนน)\n2) ข (7 คะแนน)" }, essay);
  assert.equal(fromTool.ok, true);
  const raw = '{"text":"สถานการณ์","choices":[],"answer":-1,"explain":"1) ทักลูกค้า (3 คะแนน)\n2) แจ้งหัวหน้า "ตามขั้นตอน" (7 คะแนน)\nไม่ได้คะแนน: เงียบ"}';
  const res = parseAiReply(raw.replace('"ตามขั้นตอน"', '\\"ตามขั้นตอน\\"'), essay);
  assert.equal(res.ok, true);
  if (res.ok) assert.match(res.body.explain, /\n2\) แจ้งหัวหน้า "ตามขั้นตอน"/);
});

test("parseAiReply turns literal backslash-n from a tool call into line breaks", () => {
  const essay: QuestionBody = { cat: "งานพื้นฐาน", type: "essay", topic: "", text: "x", choices: [], answer: -1, explain: "" };
  const res = parseAiReply({ text: "ก", choices: [], answer: -1, explain: "1) a (5 คะแนน)\\n2) b (5 คะแนน)" }, essay);
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.body.explain, "1) a (5 คะแนน)\n2) b (5 คะแนน)");
});

test("splitEssay turns old one-line and new multi-line prompts into scenario + points", () => {
  const old = splitEssay("ลูกค้าเยอะ ตอบให้ครบ: 1) เก็บการ์ดอย่างไร 2) จัดเรื่องลูกค้าอย่างไร (เขียนประโยคจริง) 3) แจ้งใคร");
  assert.deepEqual(old, { scenario: "ลูกค้าเยอะ", lead: "ตอบให้ครบ", points: ["เก็บการ์ดอย่างไร", "จัดเรื่องลูกค้าอย่างไร (เขียนประโยคจริง)", "แจ้งใคร"] });
  const neu = splitEssay("ปิดร้านคนเดียว\n\nตอบให้ครบ:\n1) ทำอะไรต่อ\n2) แจ้งใคร");
  assert.deepEqual(neu, { scenario: "ปิดร้านคนเดียว", lead: "ตอบให้ครบ", points: ["ทำอะไรต่อ", "แจ้งใคร"] });
  assert.equal(splitEssay("อธิบายวิธีเปิดร้าน"), null);
});

test("chain keeps the written prompt and rubric and requires a valid choice", () => {
  const chain: QuestionBody = { ...base, type: "chain", essayPrompt: "ทำอย่างไร (ตอบอย่างน้อย 2 อย่าง)", explain: "ครบ 8 คะแนน" };
  assert.deepEqual(sanitizeBody(chain), { ok: true, body: chain });
  assert.equal(sanitizeBody({ ...chain, essayPrompt: " " }).ok, false);
  assert.equal(sanitizeBody({ ...chain, answer: 4 }).ok, false);
  assert.equal(sanitizeBody({ ...chain, explain: "" }).ok, false);
  assert.deepEqual(parseAiReply({ ...chain }, chain), { ok: true, body: chain });
  assert.match(buildAiPrompt("add", chain, ""), /เลือกแล้วอธิบาย/);
});
