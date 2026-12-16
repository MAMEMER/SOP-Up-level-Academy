import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyOf, parseAiReply, sanitizeBody, type ExamQuestion, type QuestionBody } from "../lib/exam-bank.ts";
import { buildGradePrompt, drawAttempt, snapshotQuestion, toStaffQuestions } from "../lib/exam-run.ts";
import { generateGuide, guideIssues, guideLeaks, needsGuide, rubricFor, rubricItems, runGuideBatch, type GuideAsk } from "../lib/exam-guide.ts";
import { planImport } from "../lib/exam-import.ts";

const RUBRIC = "1) ติดต่อลูกค้า ขอโทษ คืนส่วนที่เก็บเกิน (3)\n2) จดเวลา เลขบิล จำนวนเงิน (3)\n3) หาสาเหตุและวิธีป้องกัน (2)\nไม่ได้คะแนน: เงียบไว้ไม่บอกใคร";
const GOOD = ["จะดูแลลูกค้าคนนี้อย่างไร (3 คะแนน)", "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)", "จะป้องกันไม่ให้เกิดซ้ำอย่างไร (2 คะแนน)"];
const LEAKY = ["ขอโทษและคืนเงินส่วนที่เก็บเกิน (3 คะแนน)", "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)", "จะป้องกันไม่ให้เกิดซ้ำอย่างไร (2 คะแนน)"];

const essay = (id: string, extra: Partial<ExamQuestion> = {}): ExamQuestion => ({
  id, cat: "งานพื้นฐาน", type: "essay", topic: "", text: `ลูกค้าโดนคิดเงินเกิน ${id} คุณจะทำอย่างไร (ตอบอย่างน้อย 3 อย่าง)`,
  choices: [], answer: -1, explain: RUBRIC, status: "use", seq: 1, note: "", by: "t", updatedAt: "v1", ...extra
});

const headings = (list: string[]) => ({ headings: list.map((h) => {
  const m = h.match(/^(.*) \((\d+) คะแนน\)$/)!;
  return { title: m[1], points: Number(m[2]) };
}) });

test("rubricItems reads scored lines and skips the ไม่ได้คะแนน line", () => {
  assert.deepEqual(rubricItems(RUBRIC).map((r) => r.points), [3, 3, 2]);
  assert.equal(rubricItems(RUBRIC)[0].text, "ติดต่อลูกค้า ขอโทษ คืนส่วนที่เก็บเกิน");
});

test("leak check: aspect headings pass, headings that copy the rubric are rejected", () => {
  assert.deepEqual(guideIssues(GOOD, RUBRIC), []);
  assert.equal(guideLeaks(LEAKY[0], RUBRIC), true);
  assert.equal(guideLeaks("จดเลขบิลและจำนวนเงิน (3 คะแนน)", RUBRIC), true);
  // a topic word the question already uses is not a leak; the same word missing from the question is
  assert.equal(guideLeaks("ต้นเทิร์นทำอะไรก่อน (2 คะแนน)", "1) จั่วการ์ดตอนต้นเทิร์น (2)", "สอนว่าต้นเทิร์นต้องทำอะไร"), false);
  assert.equal(guideLeaks("ต้นเทิร์นทำอะไรก่อน (2 คะแนน)", "1) จั่วการ์ดตอนต้นเทิร์น (2)", "สอนวิธีเล่น"), true);
  // one shared everyday word is not a leak
  assert.equal(guideLeaks("ต้องแจ้งเรื่องเงินกับใครบ้าง (3 คะแนน)", RUBRIC), false);
  assert.match(guideIssues(LEAKY, RUBRIC).join(" "), /บอกคำตอบ/);
  // wrong total, missing points, examples
  assert.match(guideIssues(["จะดูแลลูกค้าคนนี้อย่างไร (6 คะแนน)", "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)"], RUBRIC).join(" "), /คะแนนรวม/);
  assert.match(guideIssues(["จะดูแลลูกค้าคนนี้อย่างไร", "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)"], RUBRIC).join(" "), /ลงท้ายด้วยคะแนน/);
  assert.match(guideIssues(["ดูแลลูกค้าอย่างไร เช่น โทรหา (3 คะแนน)", "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)", "จะป้องกันอย่างไร (2 คะแนน)"], RUBRIC).join(" "), /เช่น/);
});

test("guide round-trips to the staff payload; rubric and answer never do", () => {
  const chain: ExamQuestion = { ...essay("c"), type: "chain", choices: ["ก1", "ข1", "ค1", "ง1"], answer: 2, essayPrompt: "อธิบายว่าจะทำอะไรต่อ (ตอบอย่างน้อย 3 อย่าง)", guide: GOOD };
  const e = essay("e", { guide: GOOD });
  const set = { questions: [snapshotQuestion(e), snapshotQuestion(chain)] };
  const staff = toStaffQuestions(set, ["e", "c"]);
  assert.deepEqual(staff.map((q) => q.guide), [GOOD, GOOD]);
  for (const q of staff) {
    assert.equal("explain" in q, false);
    assert.equal("answer" in q, false);
    assert.equal(JSON.stringify(q).includes("เลขบิล"), false);
  }
  // mc never carries a guide, questions without one don't get an empty field
  const mc = { ...essay("m"), type: "mc" as const, choices: ["a", "b", "c", "d"], answer: 0, guide: GOOD };
  const plain = essay("p");
  const [m, p] = toStaffQuestions({ questions: [snapshotQuestion(mc), snapshotQuestion(plain)] }, ["m", "p"]);
  assert.equal(m.guide, undefined);
  assert.equal("guide" in p, false);
});

test("a drawn variant keeps the question's guide unless it has its own", () => {
  const own = ["หัวข้อของแบบนี้ (8 คะแนน)"];
  const q = essay("v", { guide: GOOD, variants: [{ text: "สถานการณ์อื่น", choices: [], source: "s", at: "a" }] });
  const q2 = essay("w", { guide: GOOD, variants: [{ text: "สถานการณ์ใหม่", choices: [], guide: own, source: "s", at: "a" }] });
  const plan = { questions: [], plan: [{ cat: "งานพื้นฐาน", mc: 0, essay: 2 }] };
  for (let i = 0; i < 20; i++) {
    const drawn = drawAttempt(plan, [q, q2], `seed${i}`)!;
    for (const d of drawn) {
      if (d.qid === "v") assert.deepEqual(d.guide, GOOD);
      else assert.deepEqual(d.guide, d.text === "สถานการณ์ใหม่" ? own : GOOD);
    }
  }
});

test("grading prompt lists the guide and asks to grade each heading against its rubric item", () => {
  const prompt = buildGradePrompt({ ...snapshotQuestion(essay("g", { guide: GOOD })) }, "ขอโทษลูกค้า");
  assert.match(prompt, /ตอบให้ครอบคลุม/);
  assert.match(prompt, /1\. จะดูแลลูกค้าคนนี้อย่างไร \(3 คะแนน\)/);
  assert.match(prompt, /ตรวจทีละหัวข้อ/);
  assert.doesNotMatch(buildGradePrompt(snapshotQuestion(essay("n")), "x"), /ตรวจทีละหัวข้อ/);
});

test("sanitizeBody keeps the guide for written questions; bodyOf leaves it out so guide edits keep variants", () => {
  const res = sanitizeBody({ ...essay("s"), guide: [" จะดูแลลูกค้าอย่างไร (3 คะแนน) ", "", "x".repeat(300)] });
  assert.ok(res.ok);
  assert.deepEqual(res.body.guide, ["จะดูแลลูกค้าอย่างไร (3 คะแนน)", "x".repeat(120)]);
  assert.equal("guide" in bodyOf({ ...res.body }), false);
  const mc = sanitizeBody({ cat: "งานพื้นฐาน", type: "mc", text: "q", choices: ["a", "b"], answer: 0, guide: GOOD });
  assert.ok(mc.ok);
  assert.equal(mc.body.guide, undefined);
});

test("AI-written essay must bring a safe guide; a rewrite with the same rubric may keep the old one", () => {
  const base: QuestionBody = { ...bodyOf(essay("a")) };
  const reply = { text: "ลูกค้าโดนคิดเงินเกิน คุณจะทำอย่างไร (ตอบอย่างน้อย 3 อย่าง)", choices: [], answer: -1, explain: RUBRIC };
  assert.equal(parseAiReply({ ...reply, guide: [] }, base).ok, false);
  assert.equal(parseAiReply({ ...reply, guide: LEAKY }, base).ok, false);
  const good = parseAiReply({ ...reply, guide: GOOD }, base);
  assert.ok(good.ok && good.body.guide?.length === 3);
  const kept = parseAiReply({ ...reply, guide: LEAKY }, { ...base, guide: GOOD });
  assert.ok(kept.ok);
  assert.deepEqual(kept.body.guide, GOOD);
});

test("generateGuide retries once with the reason, then gives up on a leaky answer", async () => {
  const prompts: string[] = [];
  let calls = 0;
  const ask: GuideAsk = async (prompt) => {
    prompts.push(prompt);
    return headings(calls++ === 0 ? LEAKY : GOOD);
  };
  assert.deepEqual(await generateGuide(essay("r"), ask), GOOD);
  assert.equal(calls, 2);
  assert.match(prompts[1], /รอบก่อนใช้ไม่ได้: .*บอกคำตอบ/);
  let n = 0;
  assert.equal(await generateGuide(essay("r"), async () => (n++, headings(LEAKY))), null);
  assert.equal(n, 2);
  assert.equal(await generateGuide(essay("r"), async () => { throw Error("incomplete"); }), null);
});

test("bulk guide generation is chunked (≤5) and resumes after the tab closes", async () => {
  const store = new Map<string, ExamQuestion>();
  for (let i = 0; i < 7; i++) store.set(`q${i}`, essay(`q${i}`, { seq: i }));
  store.set("done", essay("done", { guide: GOOD }));
  store.set("drop", essay("drop", { status: "drop" }));
  store.set("mc", { ...essay("mc"), type: "mc", choices: ["a", "b", "c", "d"], answer: 0 });
  const asked: string[] = [];
  const ask: GuideAsk = async (prompt) => {
    asked.push(prompt);
    // q3 always leaks → fails both rounds
    return headings(prompt.includes("เกิน q3 ") ? LEAKY : GOOD);
  };
  const save = async (q: ExamQuestion, expected: string) => {
    if (store.get(q.id)?.updatedAt !== expected) throw Error("stale");
    store.set(q.id, q);
  };
  const list = () => [...store.values()];
  assert.equal(list().filter(needsGuide).length, 7);

  // first call: 5 questions, then the tab closes
  const first = await runGuideBatch({ list: list(), skip: [], ask, save, by: "แชมป์", now: () => "v2" });
  assert.equal(first.saved.length + first.failed.length, 5);
  assert.deepEqual(first.failed, ["q3"]);
  assert.equal(first.remaining, 2);
  assert.equal(list().filter(needsGuide).length, 3); // q3 + 2 untouched

  // re-run from scratch (fresh skip list): continues with what's still missing, never redoes saved ones
  const before = asked.length;
  const second = await runGuideBatch({ list: list(), skip: [], ask, save, by: "แชมป์", now: () => "v2" });
  assert.deepEqual(second.saved.map((q) => q.id).sort(), ["q5", "q6"]);
  assert.deepEqual(second.failed, ["q3"]);
  assert.equal(second.remaining, 0);
  assert.equal(asked.length - before, 2 + 2); // q5, q6 once + q3 twice
  for (const q of second.saved) assert.deepEqual(store.get(q.id)!.guide, GOOD);

  // in one run the client passes failed ids back as skip → loop ends
  const third = await runGuideBatch({ list: list(), skip: ["q3"], ask, save, by: "แชมป์" });
  assert.deepEqual(third, { saved: [], failed: [], remaining: 0 });
  assert.equal(store.get("drop")!.guide, undefined);
  assert.equal(store.get("mc")!.guide, undefined);

  // a question edited meanwhile is not overwritten
  store.set("q3", essay("q3", { text: "ลูกค้าโดนคิดเงินเกิน q3b คุณจะทำอย่างไร", updatedAt: "v1" }));
  const stale = await runGuideBatch({ list: [{ ...store.get("q3")!, updatedAt: "old" }], skip: [], ask, save, by: "x" });
  assert.deepEqual(stale.failed, ["q3"]);
  assert.equal(store.get("q3")!.guide, undefined);
});

test("import carries an optional guide onto new chains", () => {
  const bank = [essay("src")];
  const form = { scene: "ฉาก", ask: "ถาม", c: ["1", "2", "3", "4"], write: "เขียน" };
  const { writes } = planImport(bank, { version: "t", mc: [], essays: [],
    chains: [{ sourceId: "src", cat: "งานพื้นฐาน", forms: [form, { ...form, scene: "ฉาก2", guide: ["อื่น (8 คะแนน)"] }], a: 1, rubric: RUBRIC.split("\n"), guide: GOOD }] }, "t", "now");
  assert.deepEqual(writes[0].guide, GOOD);
  assert.deepEqual(writes[0].variants?.[0].guide, ["อื่น (8 คะแนน)"]);
});

test("questions without a scored rubric still get a guide: suggested rubric first, else the full points", async () => {
  const bare = essay("bare", { explain: "" });
  assert.equal(needsGuide(bare), true);
  assert.deepEqual(rubricFor(bare), { rubric: "", total: 10 });
  const imported = essay("imp", { explain: "", suggestedRubric: { status: "review", rubric: RUBRIC.split("\n") } });
  assert.equal(rubricFor(imported).rubric, RUBRIC);
  // imported rubric is used for the leak check
  assert.equal(await generateGuide(imported, async () => headings(LEAKY)), null);
  assert.deepEqual(await generateGuide(imported, async () => headings(GOOD)), GOOD);
  // no rubric at all: headings must add up to the question's full points (essay 10)
  const ten = ["จะดูแลลูกค้าอย่างไร (5 คะแนน)", "ต้องบันทึกอะไร (5 คะแนน)"];
  assert.equal(await generateGuide(bare, async () => headings(GOOD)), null);
  let prompt = "";
  assert.deepEqual(await generateGuide(bare, async (p) => (prompt = p, headings(ten))), ten);
  assert.match(prompt, /คะแนนรวม 10 คะแนน/);
  const chain = { ...bare, type: "chain" as const };
  assert.equal(rubricFor(chain).total, 8);
});
