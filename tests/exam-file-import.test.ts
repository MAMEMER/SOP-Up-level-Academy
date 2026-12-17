import test from "node:test";
import assert from "node:assert/strict";
import { AI_RULES, bodyOf, gameTag, parseAiReply, sameContent, sanitizeBody, type ExamQuestion } from "../lib/exam-bank.ts";
import { planFileImport, MAX_IMPORT_BYTES } from "../lib/exam-file-import.ts";
import { drawAttempt, snapshotQuestion, toStaffQuestions } from "../lib/exam-run.ts";

const mc: ExamQuestion = {
  id: "m1", cat: "กติกาเกมพื้นฐาน (สอนลูกค้าให้เล่นเป็น)", type: "mc", status: "use", seq: 3, topic: "",
  text: "ในเกม Disney Lorcana ผู้เล่นได้ lore จากอะไร", choices: ["ส่งตัวละคร quest", "จั่วการ์ด", "ลงการ์ดเข้า inkwell", "challenge ตัวละครฝั่งตรงข้าม"],
  answer: 0, explain: "quest ได้ lore", note: "", by: "", updatedAt: "old"
};
const essay: ExamQuestion = { ...mc, id: "e1", type: "essay", cat: "งานพื้นฐาน", text: "อธิบายการเปิดร้าน (ตอบอย่างน้อย 3 อย่าง)", choices: [], answer: -1, explain: "1) เปิดไฟ (3 คะแนน)" };
const pool = {
  stems: ["ใน Disney Lorcana ได้ lore อย่างไร", "Disney Lorcana: วิธีเก็บ lore คืออะไร", "ผู้เล่น Lorcana เก็บ lore ด้วยวิธีใด"],
  right: ["ส่งตัวละครที่พร้อมไป quest", "exert ตัวละครเพื่อ quest", "ใช้ตัวละครที่ ready ทำ quest"],
  wrong: Array.from({ length: 10 }, (_, i) => `ตัวลวงแบบที่ ${i + 1} ที่ดูเป็นไปได้`)
};
const file = (o: object) => JSON.stringify({ importVersion: "2026-12-16-a", ...o });

test("game: sanitize keeps a valid game, drops junk, and only labels the three games", () => {
  const ok = sanitizeBody({ ...bodyOf(mc), game: "lorcana" });
  assert.ok(ok.ok && ok.body.game === "lorcana");
  const junk = sanitizeBody({ ...bodyOf(mc), game: "yugioh" });
  assert.ok(junk.ok && !("game" in junk.body));
  assert.equal(gameTag("pokemon"), "Pokémon TCG");
  assert.equal(gameTag("lorcana"), "Disney Lorcana");
  assert.equal(gameTag("riftbound"), "Riftbound");
  assert.equal(gameTag("general"), "");
  assert.equal(gameTag(undefined), "");
  // the tag alone is not a content change (keeps pool/variants on save)
  assert.ok(sameContent(mc, { ...bodyOf(mc), game: "lorcana" }));
  assert.ok(!sameContent(mc, { ...bodyOf(mc), text: "อื่น" }));
});

test("game: round-trips save → snapshot → staff payload without leaking answers", () => {
  const saved = sanitizeBody({ ...bodyOf(mc), game: "riftbound" });
  assert.ok(saved.ok);
  const q: ExamQuestion = { ...mc, ...saved.body };
  const snap = snapshotQuestion(q);
  assert.equal(snap.game, "riftbound");
  const [staff] = toStaffQuestions({ questions: [snap] }, [snap.qid]);
  assert.equal(staff.game, "riftbound");
  assert.deepEqual(Object.keys(staff).sort(), ["cat", "choices", "game", "qid", "text", "type"]);
  assert.ok(!("answer" in staff) && !("explain" in staff));
  const plain = toStaffQuestions({ questions: [snapshotQuestion(mc)] }, [mc.id])[0];
  assert.ok(!("game" in plain));
  // drawn attempts (plan sets) keep the tag too
  const drawn = drawAttempt({ questions: [], plan: [{ cat: q.cat, mc: 1, essay: 0 }] }, [q], "seed");
  assert.equal(drawn?.[0].game, "riftbound");
});

test("game: AI reply keeps the base game unless the AI sets a valid one", () => {
  const reply = { text: "ใน Pokémon TCG ต้องมีการ์ดกี่ใบในเด็ค", choices: ["60 ใบ", "40 ใบ", "50 ใบ", "70 ใบ"], answer: 0, explain: "60" };
  const kept = parseAiReply(reply, { ...bodyOf(mc), game: "pokemon" });
  assert.ok(kept.ok && kept.body.game === "pokemon");
  const set = parseAiReply({ ...reply, game: "lorcana" }, bodyOf(mc));
  assert.ok(set.ok && set.body.game === "lorcana");
});

test("AI_RULES tells the AI to name the game and allows English game terms", () => {
  assert.match(AI_RULES, /ข้อสอบกติกาเกม\/การ์ด ต้องบอกในโจทย์เสมอว่าเป็นเกมอะไร \(Pokémon TCG \/ Disney Lorcana \/ Riftbound\) และตั้ง game ให้ตรง/);
  assert.match(AI_RULES, /Lorcana และ Riftbound ใช้ศัพท์เกมภาษาอังกฤษตามการ์ดจริงได้/);
  for (const w of ["inkwell", "quest", "lore", "exert", "Bodyguard", "Evasive", "Rush", "Ward", "Shift", "Song",
    "Champion", "Legend", "Rune", "Battlefield", "Unit", "Gear", "Spell", "Might", "Conquer", "Hold", "Showdown"]) assert.ok(AI_RULES.includes(w), w);
  assert.match(AI_RULES, /ภาษาไทยส่วนอื่นเขียนปกติ/);
});

test("file import: dry run lists updates, creates, unknown ids and invalid items", () => {
  const raw = file({
    note: "ตรวจแล้ว",
    updates: [
      { id: "m1", game: "lorcana", pool, poolStatus: "active" },
      { id: "e1", text: "อธิบายการเปิดร้านตอนเช้า (ตอบอย่างน้อย 3 อย่าง)" },
      { id: "nope", game: "pokemon" },
      { id: "e1", game: "general" },
      { id: "m1x", choices: ["a"] },
      { id: "bad", extra: true }
    ],
    create: [
      { newId: "riftbound-1", cat: "กติกาเกมพื้นฐาน (สอนลูกค้าให้เล่นเป็น)", type: "mc", game: "riftbound", status: "active",
        text: "ใน Riftbound ผู้เล่นชนะเกมเมื่อทำอะไร", choices: ["ได้ 8 แต้มจากการ Conquer และ Hold", "Unit หมดมือ", "Rune ครบ 12", "Legend ถูกทำลาย"], answer: 0 },
      { newId: "chain-1", cat: "งานพื้นฐาน", type: "chain", status: "review", text: "ลูกค้าถามเรื่องจองบ็อกซ์ ควรทำอย่างไรก่อน",
        choices: ["ตรวจรอบจองในระบบ", "รับเงินทันที", "บอกว่าหมดแล้ว", "ให้ลูกค้ามาใหม่"], answer: 0, essayPrompt: "อธิบายขั้นต่อไป (ตอบอย่างน้อย 2 อย่าง)", rubric: ["1) ตรวจรอบ (4 คะแนน)", "2) แจ้งเงื่อนไข (4 คะแนน)"] },
      { newId: "dup-choice", cat: "งานพื้นฐาน", type: "mc", status: "active", text: "ข้อซ้ำ", choices: ["a", "a", "b", "c"], answer: 0 },
      { newId: "m1", cat: "งานพื้นฐาน", type: "essay", status: "review", text: "ชนรหัสเดิม" },
      { newId: "bad/id", cat: "งานพื้นฐาน", type: "essay", status: "review", text: "x" },
      { newId: "wrong-cat", cat: "ไม่มีหมวดนี้", type: "essay", status: "review", text: "x" }
    ]
  });
  const plan = planFileImport([mc, essay], raw, "admin", "now");
  assert.ok(!("error" in plan));
  const { summary, writes } = plan;
  assert.equal(summary.version, "2026-12-16-a");
  assert.equal(summary.note, "ตรวจแล้ว");
  assert.equal(summary.updated, 2);
  assert.equal(summary.created, 2);
  assert.equal(summary.pools, 1);
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.unknown, ["nope", "m1x"]);
  assert.deepEqual(summary.invalid.map(x => x.ref).sort(), ["bad", "bad/id", "dup-choice", "e1", "m1", "wrong-cat"].sort());

  const m = writes.find(q => q.id === "m1")!;
  assert.equal(m.game, "lorcana");
  assert.equal(m.pool?.status, "active");
  assert.equal(m.text, mc.text, "game-only update keeps the question");
  assert.equal(m.prev, undefined);
  const e = writes.find(q => q.id === "e1")!;
  assert.match(e.text, /ตอนเช้า/);
  assert.deepEqual(e.prev, bodyOf(essay), "text change keeps the old body for ย้อน");
  const r = writes.find(q => q.id === "riftbound-1")!;
  assert.equal(r.status, "use");
  assert.equal(r.game, "riftbound");
  assert.equal(r.seq, 4);
  const c = writes.find(q => q.id === "chain-1")!;
  assert.equal(c.status, "review");
  assert.equal(c.explain, "1) ตรวจรอบ (4 คะแนน)\n2) แจ้งเงื่อนไข (4 คะแนน)");
  assert.ok(writes.every(q => q.importVersions?.includes("2026-12-16-a")));
  // input bank untouched (pure)
  assert.equal(mc.game, undefined);
});

test("file import: the same importVersion twice writes nothing", () => {
  const raw = file({ updates: [{ id: "m1", game: "lorcana" }],
    create: [{ newId: "n1", cat: "งานพื้นฐาน", type: "essay", status: "review", text: "อธิบาย (ตอบอย่างน้อย 2 อย่าง)", rubric: "1) a (10 คะแนน)" }] });
  const first = planFileImport([mc], raw, "a", "t1");
  assert.ok(!("error" in first));
  assert.equal(first.writes.length, 2);
  const bank = [...new Map([mc, ...first.writes].map(q => [q.id, q])).values()];
  const again = planFileImport(bank, raw, "b", "t2");
  assert.ok(!("error" in again));
  assert.equal(again.writes.length, 0);
  assert.equal(again.summary.already, 2);
  // a new version of the file applies again
  const next = planFileImport(bank, raw.replace("2026-12-16-a", "2026-12-16-b"), "b", "t3");
  assert.ok(!("error" in next));
  assert.equal(next.summary.updated, 1);
  assert.equal(next.summary.invalid.length, 1, "existing id in create is never overwritten");
});

test("file import: pool lint, choice lint and pool rules are enforced", () => {
  const raw = file({ updates: [
    { id: "m1", pool: { ...pool, wrong: [...pool.wrong.slice(0, 9), "ถูกทุกข้อ"] } },
    { id: "e1", pool },
  ] });
  const plan = planFileImport([mc, essay], raw, "a", "t");
  assert.ok(!("error" in plan));
  assert.equal(plan.writes.length, 0);
  assert.equal(plan.summary.invalid.length, 2);
  const short = planFileImport([mc], file({ updates: [{ id: "m1", pool: { ...pool, wrong: pool.wrong.slice(0, 4) }, poolStatus: "active" }] }), "a", "t");
  assert.ok(!("error" in short));
  assert.match(short.summary.invalid[0].reason, /ขั้นต่ำ/);
  const review = planFileImport([mc], file({ updates: [{ id: "m1", pool: { ...pool, wrong: pool.wrong.slice(0, 4) } }] }), "a", "t");
  assert.ok(!("error" in review));
  assert.equal(review.writes[0].pool?.status, "review");
  const choiceRef = planFileImport([mc], file({ updates: [{ id: "m1", choices: ["ถูกเฉพาะข้อ ก", "b", "c", "d"] }] }), "a", "t");
  assert.ok(!("error" in choiceRef));
  assert.equal(choiceRef.summary.invalid.length, 1);
});

test("file import: rejects broken files as a whole", () => {
  assert.match((planFileImport([], "{", "a", "t") as { error: string }).error, /JSON/);
  assert.ok("error" in planFileImport([], JSON.stringify({ updates: [] }), "a", "t"));
  assert.ok("error" in planFileImport([], file({}), "a", "t"));
  assert.match((planFileImport([], " ".repeat(MAX_IMPORT_BYTES + 1), "a", "t") as { error: string }).error, /5 MB/);
});

test("file import: pool groups are kept and must come from wrong", () => {
  const groups = [pool.wrong.slice(0, 3), pool.wrong.slice(3, 6), pool.wrong.slice(6, 8)];
  const ok = planFileImport([mc], file({ updates: [{ id: "m1", pool: { ...pool, groups }, poolStatus: "active" }] }), "admin", "now");
  assert.ok(!("error" in ok));
  assert.deepEqual(ok.writes[0].pool?.groups, groups);
  const bad = planFileImport([mc], file({ updates: [{ id: "m1", pool: { ...pool, groups: [["ไม่อยู่ใน wrong"]] } }] }), "admin", "now");
  assert.ok(!("error" in bad) && bad.summary.invalid.length === 1);
});
