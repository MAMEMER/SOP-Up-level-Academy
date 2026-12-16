// หัวข้อแนะนำการตอบ (guide) ของข้ออธิบาย / ส่วนเขียนของ chain.
// บอกพนักงานว่า "ต้องเขียนเรื่องอะไรบ้าง" ทีละหัวข้อ ตามเกณฑ์ให้คะแนนแต่ละข้อ — ไม่บอกคำตอบ.
// เป็นแค่คำแนะนำบนหน้าจอ พนักงานเห็นได้ (เกณฑ์ explain ยังไม่ถูกส่งไปหน้าพนักงานเหมือนเดิม).

import type { ExamQuestion, QuestionBody } from "./exam-bank.ts";

export const GUIDE_MAX = 4;
const MAX_HEADING = 120;

export const GUIDE_RULE = `- ข้ออธิบายและ chain ต้องมี guide = หัวข้อแนะนำการตอบ 2–4 หัวข้อ หัวข้อละหนึ่งข้อของเกณฑ์ บอกแค่ "ต้องเขียนเรื่องอะไร" เป็นคำถามสั้นๆ ลงท้ายด้วยคะแนนของข้อนั้น เช่น "จะดูแลลูกค้าคนนี้อย่างไร (3 คะแนน)" "ต้องบันทึกอะไรไว้บ้าง (3 คะแนน)" "จะป้องกันไม่ให้เกิดซ้ำอย่างไร (2 คะแนน)"
- guide ห้ามบอกคำตอบ ห้ามยกคำหรือวลีจากเกณฑ์มาใส่ ห้ามมีตัวอย่าง คำว่า "เช่น" หรือขั้นตอนที่ต้องทำ คะแนนรวมของ guide เท่ากับคะแนนรวมของเกณฑ์`;

export const GUIDE_LEAD = "ตอบให้ครอบคลุม:";
export const GUIDE_HINT = "เขียนเป็นข้อๆ ได้ ตอบสั้นๆ แต่ให้ครบทุกหัวข้อ";

const emoji = /\p{Extended_Pictographic}/gu;

/** Cleans a guide from the browser, the AI or an import. Blank lines dropped, at most 4 headings. */
export function sanitizeGuide(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((h) => (typeof h === "string" ? h.replace(emoji, "").replace(/\s+/g, " ").trim().slice(0, MAX_HEADING) : ""))
    .filter(Boolean)
    .slice(0, GUIDE_MAX);
}

/** The guide to show for a question — only written questions have one. */
export function guideOf(q: { type: string; guide?: unknown }): string[] {
  return q.type === "mc" ? [] : sanitizeGuide(q.guide);
}

/* ---------------- rubric ---------------- */

const pointsRe = /\(\s*(\d+(?:\.\d+)?)\s*(?:คะแนน)?\s*\)/g;

/** Scored rubric lines and their points, e.g. "ติดต่อลูกค้า ขอโทษ (3)" → { text, points: 3 }. "ไม่ได้คะแนน" lines are skipped. */
export function rubricItems(explain: string): { text: string; points: number }[] {
  return String(explain || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !/^ไม่ได้คะแนน/.test(line))
    .flatMap((line) => {
      const all = [...line.matchAll(pointsRe)];
      const last = all[all.length - 1];
      if (!last) return [];
      return [{ text: line.replace(pointsRe, "").replace(/^\s*\d+[).]\s*/, "").trim(), points: Number(last[1]) }];
    });
}

export function headingPoints(heading: string): number | null {
  const all = [...heading.matchAll(pointsRe)];
  return all.length ? Number(all[all.length - 1][1]) : null;
}

/* ---------------- leak check ---------------- */

// Words that name an ASPECT (how / what / customer / prevent …) — sharing them with the rubric is fine.
const GENERIC = [
  "อย่างไร", "ยังไง", "อะไร", "บ้าง", "ไหน", "ใคร", "เมื่อไร", "เมื่อไหร่", "เท่าไร", "ทำไม", "หรือไม่", "ไหม",
  "ต้อง", "ควร", "จะ", "ให้", "ไม่", "ได้", "ไว้", "และ", "หรือ", "กับ", "ของ", "ที่", "ใน", "แล้ว", "ก่อน", "หลัง", "ตอน",
  "เรื่อง", "วิธี", "ขั้นตอน", "สิ่ง", "คนนี้", "คน", "ครั้ง", "นี้", "นั้น", "ทำ", "เกิด", "ซ้ำ", "ต่อ", "ไป", "มา",
  "ลูกค้า", "ร้าน", "พนักงาน", "สินค้า", "คะแนน", "ดูแล", "ป้องกัน", "บันทึก", "จัดการ", "แก้ไข", "แก้", "ปัญหา",
  "สาเหตุ", "เหตุผล", "ตรวจสอบ", "สื่อสาร", "อธิบาย", "ติดตาม", "ผล", "เหตุการณ์", "สถานการณ์", "ระหว่าง"
].sort((a, b) => b.length - a.length);

const strip = (s: string) => s.normalize("NFC").toLowerCase().replace(pointsRe, " ").replace(/[\s\d().,:;"'“”‘’!?/\\\-–—]+/g, "");

/**
 * True when a heading copies answer words from the rubric: after removing generic aspect words,
 * any LEAK_RUN+ consecutive characters of the heading also appear in the rubric. A run of 4 caught
 * single shared Thai words ("แจ้ง", "เงิน") and rejected ~85% of guides on the live bank.
 */
const LEAK_RUN = 6;
export function guideLeaks(heading: string, explain: string, question = ""): boolean {
  const rubric = strip(rubricItems(explain).map((r) => r.text).join(" ") || explain);
  if (!rubric) return false;
  // Words the question itself already uses (เทิร์น, เพื่อน, สาขา …) name the topic, not the answer.
  const asked = strip(question);
  let rest = heading.normalize("NFC").toLowerCase().replace(pointsRe, " ");
  for (const w of GENERIC) rest = rest.split(w).join("|");
  const segments = rest.split("|").map(strip).filter((s) => s.length >= LEAK_RUN);
  return segments.some((seg) => {
    for (let i = 0; i + LEAK_RUN <= seg.length; i++) {
      const run = seg.slice(i, i + LEAK_RUN);
      if (rubric.includes(run) && !asked.includes(run)) return true;
    }
    return false;
  });
}

/** Problems with a guide against its rubric. Empty = ready to save. `total` = expected points when the rubric has none per line. */
export function guideIssues(guide: string[], explain: string, total = 0, question = ""): string[] {
  const issues: string[] = [];
  const items = rubricItems(explain);
  const min = items.length ? Math.min(2, items.length) : total ? 2 : 1;
  if (guide.length < min || guide.length > GUIDE_MAX) issues.push(`ต้องมี ${min}–${GUIDE_MAX} หัวข้อ`);
  const points = guide.map(headingPoints);
  if (points.some((p) => p === null)) issues.push('ทุกหัวข้อต้องลงท้ายด้วยคะแนน เช่น "(3 คะแนน)"');
  const want = items.reduce((n, r) => n + r.points, 0) || total;
  const got = points.reduce<number>((n, p) => n + (p ?? 0), 0);
  if (want && !points.some((p) => p === null) && Math.abs(want - got) > 0.01) issues.push(`คะแนนรวมของหัวข้อ (${got}) ไม่เท่ากับเกณฑ์ (${want})`);
  const leaky = guide.filter((h) => guideLeaks(h, explain, question));
  if (leaky.length) issues.push(`บอกคำตอบจากเกณฑ์: ${leaky.join(" · ")}`);
  if (guide.some((h) => /เช่น|ตัวอย่าง/.test(h))) issues.push('ห้ามมี "เช่น" หรือตัวอย่าง');
  return issues;
}

/* ---------------- AI ---------------- */

export type GuideAsk = (prompt: string, properties: Record<string, unknown>, timeout: number, tokens?: number) => Promise<Record<string, unknown>>;

type GuideSource = Pick<QuestionBody, "type" | "text" | "essayPrompt" | "explain"> & Partial<Pick<ExamQuestion, "suggestedRubric">>;

/**
 * The rubric a guide is built and leak-checked against: the scoring rubric, else the imported rubric
 * still waiting for review (suggestedRubric), else whatever explain says. `total` = full written points
 * (essay 10 · chain 8), used when no line carries its own points.
 */
export function rubricFor(q: GuideSource): { rubric: string; total: number } {
  const total = q.type === "chain" ? 8 : 10;
  if (rubricItems(q.explain).length) return { rubric: q.explain, total };
  const suggested = (q.suggestedRubric?.rubric ?? []).join("\n");
  if (rubricItems(suggested).length) return { rubric: suggested, total };
  return { rubric: [q.explain, suggested].filter(Boolean).join("\n"), total };
}

export function needsGuide(q: Pick<ExamQuestion, "type" | "status"> & { guide?: string[] }): boolean {
  return q.type !== "mc" && q.status !== "drop" && !sanitizeGuide(q.guide).length;
}

export function buildGuidePrompt(q: GuideSource, feedback = ""): string {
  const { rubric, total } = rubricFor(q);
  const items = rubricItems(rubric);
  return [
    "คุณช่วยร้านการ์ดเกม Up Level ทำ \"หัวข้อแนะนำการตอบ\" ให้ข้อสอบข้อเขียนของพนักงานหน้าร้าน",
    "พนักงานบ่นว่าคำถามสั้นไป ไม่รู้ว่าต้องเขียนเรื่องอะไร หัวข้อนี้จะแสดงใต้คำถาม ให้รู้ว่าต้องตอบครอบคลุมเรื่องไหนบ้าง",
    "กฎ:",
    items.length
      ? `- หัวข้อละหนึ่งข้อของเกณฑ์ตามลำดับ (เกณฑ์มี ${items.length} ข้อ ถ้าเกิน 4 ข้อให้รวมข้อที่ใกล้กันจนเหลือไม่เกิน 4 หัวข้อ)`
      : `- ข้อนี้ยังไม่มีเกณฑ์แยกคะแนน ให้แบ่งเป็น 2–4 หัวข้อตามเรื่องที่คำตอบที่ดีต้องพูดถึง คะแนนรวม ${total} คะแนน`,
    "- แต่ละหัวข้อเป็นคำถามสั้นๆ ภาษาไทยง่าย ไม่เกิน 12 คำ บอกแค่ว่า \"ต้องเขียนเรื่องอะไร\" (เช่น ดูแลลูกค้าอย่างไร ต้องบันทึกอะไร ป้องกันอย่างไร)",
    "- ห้ามบอกคำตอบ ห้ามยกคำหรือวลีจากเกณฑ์มาใส่ ห้ามมีตัวอย่าง คำว่า \"เช่น\" ชื่อขั้นตอน หรือสิ่งที่ต้องทำ",
    "- points ของแต่ละหัวข้อ = คะแนนของข้อเกณฑ์นั้น (ถ้ารวมข้อ ให้รวมคะแนน) คะแนนรวมต้องเท่ากับเกณฑ์",
    "- ห้ามใช้อีโมจิ",
    "ตัวอย่าง เกณฑ์ [\"ติดต่อลูกค้า ขอโทษ คืนส่วนที่เก็บเกิน (3)\",\"จดเวลา เลขบิล จำนวนเงิน (3)\",\"หาสาเหตุและวิธีป้องกัน (2)\"]",
    "→ [{\"title\":\"จะดูแลลูกค้าคนนี้อย่างไร\",\"points\":3},{\"title\":\"ต้องบันทึกอะไรไว้บ้าง\",\"points\":3},{\"title\":\"จะป้องกันไม่ให้เกิดซ้ำอย่างไร\",\"points\":2}]",
    "ส่งคำตอบด้วยเครื่องมือ save_result {headings:[{title, points}]} (ถ้าใช้เครื่องมือไม่ได้ ตอบเป็น JSON อย่างเดียว)",
    `คำถาม: ${q.text}`,
    ...(q.type === "chain" && q.essayPrompt ? [`ส่วนที่ต้องเขียน: ${q.essayPrompt}`] : []),
    `เกณฑ์ให้คะแนน (พนักงานไม่เห็น):\n${rubric || "(ยังไม่มี)"}`,
    ...(feedback ? [`รอบก่อนใช้ไม่ได้: ${feedback} แก้ให้ถูกกฎ`] : [])
  ].join("\n");
}

const headingSchema = {
  headings: {
    type: "array",
    items: { type: "object", properties: { title: { type: "string" }, points: { type: "number" } }, required: ["title", "points"] }
  }
};

/** Turns the model's {headings:[{title,points}]} into "title (N คะแนน)" lines. */
export function formatHeadings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return sanitizeGuide(raw.map((h) => {
    const row = (h && typeof h === "object" ? h : {}) as { title?: unknown; points?: unknown };
    const title = typeof row.title === "string" ? row.title.replace(pointsRe, "").replace(/[\s:：]+$/, "").trim() : "";
    const points = Number(row.points);
    return title && Number.isFinite(points) && points > 0 ? `${title} (${Math.round(points * 2) / 2} คะแนน)` : "";
  }));
}

/** Asks the AI for a guide; one retry with the reason when a heading reveals the answer or the points don't add up. Null = no safe guide. */
export async function generateGuide(q: GuideSource, ask: GuideAsk): Promise<string[] | null> {
  const { rubric, total } = rubricFor(q);
  let feedback = "";
  for (let round = 0; round < 2; round++) {
    try {
      // Thai + default thinking needs room; a cut reply throws "incomplete" and counts as this round.
      const raw = await ask(buildGuidePrompt(q, feedback), headingSchema, 60000, 4000);
      const guide = formatHeadings(raw.headings);
      const issues = guideIssues(guide, rubric, total, `${q.text}\n${q.essayPrompt ?? ""}`);
      if (!issues.length) return guide;
      feedback = issues.join(" · ");
      console.error("exam guide rejected", q.text.slice(0, 40), feedback);
    } catch (error) {
      feedback = "";
      console.error("exam guide AI", error instanceof Error ? error.message : error);
    }
  }
  return null;
}

/* ---------------- bulk (chunked, resumable) ---------------- */

export const GUIDE_CHUNK = 5;

export type GuideBatchResult = { saved: ExamQuestion[]; failed: string[]; remaining: number };

/**
 * One server call of the bulk "สร้างหัวข้อแนะนำการตอบ": the next ≤5 written questions without a guide
 * (skipping ids that already failed in this run), generated in parallel and saved right away.
 * Saved guides persist, so a closed tab just continues from what's still missing on the next run.
 */
export async function runGuideBatch(opts: {
  list: ExamQuestion[];
  skip: string[];
  ask: GuideAsk;
  save: (q: ExamQuestion, expected: string) => Promise<void>;
  by: string;
  now?: () => string;
  limit?: number;
}): Promise<GuideBatchResult> {
  const skip = new Set(opts.skip);
  const todo = opts.list.filter((q) => needsGuide(q) && !skip.has(q.id));
  const chunk = todo.slice(0, Math.min(GUIDE_CHUNK, opts.limit ?? GUIDE_CHUNK));
  const saved: ExamQuestion[] = [];
  const failed: string[] = [];
  await Promise.all(chunk.map(async (q) => {
    const guide = await generateGuide(q, opts.ask);
    if (!guide) return void failed.push(q.id);
    const next: ExamQuestion = { ...q, guide, by: opts.by, updatedAt: (opts.now ?? (() => new Date().toISOString()))() };
    try {
      await opts.save(next, q.updatedAt);
      saved.push(next);
    } catch {
      failed.push(q.id); // edited by someone else meanwhile — next run picks it up again
    }
  }));
  return { saved, failed, remaining: todo.length - chunk.length };
}
