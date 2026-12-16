import type { ExamQuestion, QuestionVariant } from "./exam-bank.ts";

// ตรวจคำถามแบบอื่นที่นำเข้า 15 ธ.ค. — ไฟล์นำเข้าจับคู่ด้วย id แต่บางข้อในคลังถูกเขียนใหม่ไปแล้วภายใต้ id เดิม
// แบบอื่นจึงอาจถามคนละเรื่องกับคำถาม/เกณฑ์จริง. ข้อที่ยังไม่ผ่านการตรวจห้ามถูกสุ่มเข้าข้อสอบ.

type Ask = (prompt: string, properties: Record<string, unknown>, timeout: number, tokens?: number) => Promise<Record<string, unknown>>;

export const VARIANT_CHECK_CHUNK = 10;

export const isImportedVariant = (v: Pick<QuestionVariant, "source">) => /import/i.test(v.source || "");

/** In-app generator variants were already checked against the live question; imported ones must pass the check first. */
export const drawableVariant = (v: QuestionVariant) => v.verified === true || !isImportedVariant(v);

export function needsVariantCheck(q: ExamQuestion) {
  return (q.type === "essay" || q.type === "chain") &&
    (q.variants ?? []).some(v => isImportedVariant(v) && v.verified !== true);
}

export function pendingVariantChecks(bank: ExamQuestion[], after = "") {
  return bank.filter(q => needsVariantCheck(q) && q.id > after).sort((a, b) => a.id.localeCompare(b.id));
}

export function variantCheckCount(bank: ExamQuestion[]) {
  const pending = pendingVariantChecks(bank);
  return {
    questions: pending.length,
    variants: pending.reduce((n, q) => n + (q.variants ?? []).filter(v => isImportedVariant(v) && v.verified !== true).length, 0)
  };
}

/** One AI call per question: every unverified imported variant at once. Throws when the reply is unusable so the question stays pending. */
export async function checkImportedVariants(q: ExamQuestion, ask: Ask, at: string, timeout = 45000): Promise<{ question: ExamQuestion; removed: number }> {
  const all = q.variants ?? [];
  const targets = all.map((v, i) => ({ v, i })).filter(({ v }) => isImportedVariant(v) && v.verified !== true);
  if (!targets.length) return { question: q, removed: 0 };
  const live = { text: q.text, ...(q.type === "chain" ? { choices: q.choices, answer: q.answer, essayPrompt: q.essayPrompt || "" } : {}), rubric: q.explain };
  const list = targets.map(({ v }, n) => `[${n}] ${JSON.stringify({ text: v.text, ...(v.essayPrompt ? { essayPrompt: v.essayPrompt } : {}) })}`).join("\n");
  const raw = await ask(`ตรวจข้อสอบพนักงานร้าน ใช้ save_result หรือ JSON {"mismatch":[...]} เท่านั้น
คำถามจริงและเกณฑ์ให้คะแนนที่ใช้อยู่ ${JSON.stringify(live)}
คำถามแบบอื่นด้านล่างควรถามเรื่องเดียวกันด้วยสำนวนต่างกัน และตอบด้วยเกณฑ์เดียวกันได้
ตอบ mismatch เป็นเลขลำดับ (ในวงเล็บ) ของแบบที่ถามคนละเรื่อง คนละสถานการณ์ หรือใช้เกณฑ์นี้ให้คะแนนไม่ได้ ถ้าไม่แน่ใจให้ถือว่าไม่ตรง
ถ้าทุกแบบตรงให้ตอบ mismatch เป็น []
${list}`, { mismatch: { type: "array", items: { type: "integer" } } }, timeout, 1500);
  const mismatch = raw.mismatch;
  if (!Array.isArray(mismatch) || mismatch.some(n => !Number.isInteger(n) || n < 0 || n >= targets.length)) throw Error("bad check reply");
  const bad = new Set(targets.filter((_, n) => mismatch.includes(n)).map(t => t.i));
  const variants: QuestionVariant[] = [];
  const removedVariants = [...(q.removedVariants ?? [])];
  all.forEach((v, i) => {
    if (bad.has(i)) removedVariants.push({ ...v, removedAt: at, removedReason: "ไม่ตรงกับคำถาม/เกณฑ์จริง" });
    else variants.push(targets.some(t => t.i === i) ? { ...v, verified: true, verifiedAt: at } : v);
  });
  return { question: { ...q, variants, removedVariants }, removed: bad.size };
}
