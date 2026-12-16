import { test } from "node:test";
import assert from "node:assert/strict";
import { lintQuestion, buildAiPrompt, exportText, parseAiReply, sanitizeBody, splitEssay, type QuestionBody } from "../lib/exam-bank.ts";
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
  const fromTool = parseAiReply({ text: "สถานการณ์", choices: [], answer: -1, explain: "1) ก (3 คะแนน)\n2) ข (7 คะแนน)", guide: ["จะทำอะไรก่อน (3 คะแนน)", "จะแจ้งใครบ้าง (7 คะแนน)"] }, essay);
  assert.equal(fromTool.ok, true);
  const raw = '{"text":"สถานการณ์","choices":[],"answer":-1,"explain":"1) ทักลูกค้า (3 คะแนน)\n2) แจ้งหัวหน้า "ตามขั้นตอน" (7 คะแนน)\nไม่ได้คะแนน: เงียบ","guide":["จะทักทายอย่างไร (3 คะแนน)","ต้องประสานกับใคร (7 คะแนน)"]}';
  const res = parseAiReply(raw.replace('"ตามขั้นตอน"', '\\"ตามขั้นตอน\\"'), essay);
  assert.equal(res.ok, true);
  if (res.ok) assert.match(res.body.explain, /\n2\) แจ้งหัวหน้า "ตามขั้นตอน"/);
});

test("parseAiReply turns literal backslash-n from a tool call into line breaks", () => {
  const essay: QuestionBody = { cat: "งานพื้นฐาน", type: "essay", topic: "", text: "x", choices: [], answer: -1, explain: "" };
  const res = parseAiReply({ text: "ก", choices: [], answer: -1, explain: "1) a (5 คะแนน)\\n2) b (5 คะแนน)", guide: ["จะทำอะไรก่อน (5 คะแนน)", "จะแจ้งใคร (5 คะแนน)"] }, essay);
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
  const guide = ["จะทำอะไรต่อ (8 คะแนน)"];
  assert.deepEqual(parseAiReply({ ...chain, guide }, chain), { ok: true, body: { ...chain, guide } });
  assert.equal(parseAiReply({ ...chain }, chain).ok, false); // new written questions must bring a guide
  assert.match(buildAiPrompt("add", chain, ""), /เลือกแล้วอธิบาย/);
});

test("seed choices that break after shuffling are flagged, including the correct choice", () => {
  for (const id of ["m010", "m032", "m071", "m073", "m120", "m123", "m005", "m011"]) {
    assert.ok(lintQuestion(examBankSeed.find(q => q.id === id)!).length, id);
  }
  assert.deepEqual(lintQuestion(examBankSeed.find(q => q.id === "m001")!), []);
});

test("MC and chain choices must stand alone and have a valid answer", () => {
  for (const type of ["mc", "chain"] as const) {
    const clean = { ...base, type, essayPrompt: "อธิบาย", explain: "เหตุผล", choices: ["ข้อมูล", "อ่านข้อความ", "ข้อกำหนด", "ข้อควรระวัง"] };
    assert.deepEqual(lintQuestion(clean), []);
    assert.deepEqual(lintQuestion({ ...clean, choices: ["ไม่เกี่ยวข้อง", "เครื่องขัดข้อง", "ข้อมูล", "ข้อความ"] }), []);
    for (const c of ["ข้อก", "ข้อ ข.", "ทั้ง ก และ ค", "ก. และ ง.", "ถูกทั้งหมด", "ทุกข้อที่กล่าว", "ทั้งหมดที่กล่าวมา", "ไม่มีข้อใดถูก", "สีกล่อง", "กำหนดสีโปสเตอร์", "ไม่มีประโยชน์", " ข้อกำหนด "]) {
      const bad = { ...clean, choices: [c, ...clean.choices.slice(1)] };
      assert.ok(lintQuestion(bad).length, c);
      assert.equal(parseAiReply(bad, clean).ok, false, c);
    }
    for (const answer of [-1, 4, 1.5]) assert.ok(lintQuestion({ ...clean, answer }).length);
    assert.ok(lintQuestion({ ...clean, choices: clean.choices.slice(1) }).length);
  }
  assert.deepEqual(lintQuestion({ type: "essay", choices: [], answer: -1 }), []);
});
