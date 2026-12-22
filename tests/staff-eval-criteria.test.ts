import { test } from "node:test";
import assert from "node:assert/strict";
import {
  developmentSteps,
  groupResult,
  monthlyGrade,
  monthlyScore,
  promotionReadiness,
  mergeTouched,
  diffTouched,
  sanitizeTouched,
  sanitizeAnswers,
  sanitizeSkillScores,
  skillById,
  skillResult
} from "../lib/staff-eval-criteria.ts";

const fullPt = {
  system: { att: 0, chk: 1, stock: "na" as const, work: 0, svc: 1 },
  observe: { greet: [true, true, true, true], cash: [true, true, false, false], floor: [true, true, true, true], play: [true, true, true, true], hand: [true, true, true, true] },
  gate: false
};

test("monthly score needs every item answered before a total shows", () => {
  const partial = monthlyScore("pt", { system: { att: 0 }, observe: {}, gate: false });
  assert.equal(partial.total, null);
  assert.equal(partial.required, 10);
  const full = monthlyScore("pt", fullPt);
  // system: (1 + .75 + 1 + .75)/4 = .875 → 43.75 ; observe: (1+.5+1+1+1)/5 = .9 → 45
  assert.equal(full.total, 89);
  assert.equal(monthlyGrade(full.total, false).label, "ดี");
});

test("honesty gate fails the sheet regardless of score", () => {
  const r = monthlyScore("pt", { ...fullPt, gate: true });
  assert.equal(r.total, 0);
  assert.equal(monthlyGrade(r.total, true).tone, "x");
});

test("skill level rules", () => {
  const sell = skillById("sell")!;
  const lv = (row: (number | null)[]) => { const r = skillResult(sell, row); return r.state === "done" ? r.level : r.state; };
  assert.equal(lv([2, 2, 1, 4, 4]), 1);
  assert.equal(lv([2, 2, 2, 2, 2]), 2);
  assert.equal(lv([3, 3, 3, 2, 4]), 3);
  assert.equal(lv([4, 4, 3, 4, 3]), 4);
  assert.equal(lv([4, null, null, null, null]), "partial");
});

test("game group uses the best fully-rated game", () => {
  const r = groupResult("game", { "game-pkm": [2, 2, 2, 2, 2], "game-lor": [3, 3, 3, 3, 3] });
  assert.equal(r.state, "done");
  assert.equal(r.skillId, "game-lor");
});

test("development steps put below-target criteria first and show the next level", () => {
  const steps = developmentSteps("full", { sell: [3, 1, 2, 4, 3] });
  assert.equal(steps[0].criterion, "เสนอตรงงบ");
  assert.equal(steps[0].next, "อยู่ในงบ 2 จาก 3 บท");
  assert.ok(steps.every((s) => s.current < 4));
});

test("PT promotion needs all 6 skills at target and 3 monthly rounds of 80+", () => {
  const two = { sell: [2, 2, 2, 2, 2], "game-pkm": [2, 2, 2, 2, 2] };
  assert.equal(promotionReadiness("pt", two, [90, 90, 90]).known, false);
  assert.equal(promotionReadiness("pt", two, [90, 90, 90], "new").ready, false);
  const skills = { ...two, event: [2, 2, 2, 2, 2], grade: [2, 2, 2, 2, 2, 2], art: [2, 2, 2, 2, 2, 2], plan: [2, 2, 2, 2, 2] };
  assert.equal(promotionReadiness("pt", skills, [85, 90]).ready, false);
  assert.equal(promotionReadiness("pt", skills, [70, 85, 90, 81]).ready, true);
  assert.equal(promotionReadiness("pt", {}, [90, 90, 90]).known, false);
});

test("manager promotion needs level 4 on all 6 skill groups", () => {
  const near = { sell: [4, 4, 2, 4, 4], "game-lor": [4, 4, 4, 4, 4], event: [4, 4, 4, 4, 4], grade: [4, 4, 4, 4, 4, 4], art: [4, 4, 4, 4, 4, 4], plan: [4, 4, 4, 4, 4] };
  assert.equal(promotionReadiness("ft", near, []).ready, false);
  const full = { ...near, sell: [4, 4, 4, 4, 4] };
  assert.equal(promotionReadiness("ft", full, []).ready, true);
});

test("level 0 = scored zero; any 0 makes the skill level 0; unrated stays partial", () => {
  const sell = skillById("sell")!;
  const r = skillResult(sell, [0, 4, 4, 4, 4]);
  assert.equal(r.state === "done" && r.level, 0);
  assert.equal(r.state === "done" && r.score, 80);
  assert.equal(skillResult(sell, [0, null, null, null, null]).state, "partial");
  const steps = developmentSteps("full", { sell: [0, 4, 4, 4, 4] });
  assert.equal(steps[0].current, 0);
  assert.equal(steps[0].next, sell.criteria[0].levels[0]);
});

test("sanitizers drop unknown ids and out-of-range values", () => {
  const a = sanitizeAnswers({ system: { att: 9, chk: 2, online: 0, stock: "na", svc: "na" }, observe: { greet: [true, "x"] }, gate: "yes" }, "pt");
  assert.deepEqual(a.system, { chk: 2, stock: "na" });
  assert.deepEqual(a.observe.greet, [true, false, false, false]);
  assert.equal(a.gate, false);
  assert.deepEqual(sanitizeSkillScores({ sell: [5, 2, "3"], nope: [1] }), { sell: [null, 2, null, null, null] });
});

test("two examiners on the same person keep each other's scores", () => {
  type Sheet = Parameters<typeof diffTouched>[0];
  const empty: Sheet = { position: "pt", answers: { system: {}, observe: {}, gate: false }, skills: {}, notes: {} };
  // เนมบันทึกฐานประเมินการ์ดไปแล้ว
  const saved: Sheet = { ...empty, skills: { grade: [3, 3, 3, 3, 3] }, notes: { grade: "จับปลอมได้ครบ" } };
  // เครื่องแชมป์เปิดใบตอนยังว่าง แล้วให้คะแนนฐานขาย
  const champ: Sheet = { ...empty, skills: { sell: [2, 2, 2, 2, 2] } };
  const merged = mergeTouched(saved, champ, diffTouched(empty, champ));
  assert.deepEqual(merged.skills, { grade: [3, 3, 3, 3, 3], sell: [2, 2, 2, 2, 2] });
  assert.equal(merged.notes.grade, "จับปลอมได้ครบ");
  // ไม่ได้แตะผลงานรายเดือน → ไม่ทับของเดิม
  const savedMonthly: Sheet = { ...saved, answers: { system: { att: 0 }, observe: {}, gate: false } };
  assert.deepEqual(mergeTouched(savedMonthly, champ, diffTouched(empty, champ)).answers.system, { att: 0 });
  assert.equal(sanitizeTouched({ skills: ["sell", 3], answers: "yes" })?.answers, false);
  assert.equal(sanitizeTouched(undefined), null);
});
