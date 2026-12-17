// คลังข้อสอบพนักงาน (/admin/exam-bank) — pure logic shared by the page, the store and tests.
// แชมป์กับเนมแก้ข้อสอบร่วมกัน: แก้เอง · ให้ AI เขียนให้อ่านง่าย / ปรับช้อยส์ / ทำมาใหม่ · ไม่เอา · ย้อน.

import { GUIDE_RULE, guideIssues, sanitizeGuide } from "./exam-guide.ts";

export const EXAM_CATS = [
  "งานพื้นฐาน",
  "งานขั้นสูง",
  "สร้างรายได้",
  "ทีมและการสื่อสาร",
  "การใช้ระบบของร้าน",
  "กติกาเกมพื้นฐาน (สอนลูกค้าให้เล่นเป็น)"
] as const;

export type QuestionType = "mc" | "essay" | "chain";

/** Which game a rules/card question is about. Optional — old questions have none. */
export const EXAM_GAMES = ["pokemon", "lorcana", "riftbound", "general"] as const;
export type ExamGame = typeof EXAM_GAMES[number];
export const GAME_LABEL: Record<ExamGame, string> = { pokemon: "Pokémon TCG", lorcana: "Disney Lorcana", riftbound: "Riftbound", general: "ทั่วไป" };
export function parseGame(v: unknown): ExamGame | undefined {
  return (EXAM_GAMES as readonly unknown[]).includes(v) ? v as ExamGame : undefined;
}
/** Label shown before the question text — only for a specific game, nothing for "general" or untagged. */
export function gameTag(v: unknown): string {
  const g = parseGame(v);
  return g && g !== "general" ? GAME_LABEL[g] : "";
}
export const questionLabel = { mc: "ปรนัย", essay: "อธิบาย", chain: "เลือกแล้วอธิบาย" };
export type QuestionStatus = "use" | "drop" | "review";

/** The editable part of a question — what a person or the AI changes. */
export type QuestionBody = {
  cat: string;
  type: QuestionType;
  topic: string;
  text: string;
  choices: string[];
  /** index of the correct choice; -1 for essay */
  answer: number;
  essayPrompt?: string;
  explain: string;
  game?: ExamGame;
  /** หัวข้อแนะนำการตอบของข้อเขียน (essay / ส่วนเขียนของ chain) — staff see it, it never contains the answer. Not part of bodyOf. */
  guide?: string[];
};

/** A variant without its own guide uses the question's guide (same rubric, same aspects). */
export type QuestionVariant = Pick<QuestionBody, "text" | "choices" | "essayPrompt" | "guide"> & {
  source: string; at: string;
  /** imported variants: true once the AI confirmed it asks the same thing as the live question + rubric */
  verified?: boolean; verifiedAt?: string;
};

export type ExamQuestion = QuestionBody & {
  importVersion?: string;
  /** versions of generic JSON imports already applied to this question (idempotency) */
  importVersions?: string[];
  suggestedRubric?: { status: "review"; rubric: string[] };
  rewriteOf?: string;
  pool?: ChoicePool;
  variants?: QuestionVariant[];
  /** audit trail: variants taken out by the import check, never drawn */
  removedVariants?: (QuestionVariant & { removedAt: string; removedReason: string })[];
  id: string;
  status: QuestionStatus;
  seq: number;
  /** warning shown on the card, e.g. "ไฟล์เดิมไม่ได้ติ๊กเฉลย" — cleared on the next save */
  note: string;
  /** the body before the last change, for ย้อน */
  prev?: QuestionBody;
  by: string;
  updatedAt: string;
};

export type SeedQuestion = QuestionBody & { id: string; note: string; seq: number };

export type AiKind = "simple" | "choices" | "redo" | "add";

const MAX_TEXT = 1500;
const MAX_CHOICE = 400;
const MAX_CHOICES = 6;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Cleans a body coming from the browser or the AI. Returns an error message instead of a body when it can't be saved. */
export function sanitizeBody(raw: unknown): { ok: true; body: QuestionBody } | { ok: false; error: string } {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const type: QuestionType = src.type === "chain" || src.type === "essay" ? src.type : "mc";
  const cat = str(src.cat, 80);
  const text = str(src.text, MAX_TEXT);
  if (!text) return { ok: false, error: "ใส่คำถามก่อน" };
  if (!(EXAM_CATS as readonly string[]).includes(cat)) return { ok: false, error: "เลือกหมวดก่อน" };
  let choices: string[] = [];
  let answer = -1;
  if (type !== "essay") {
    const rawChoices = Array.isArray(src.choices) ? src.choices : [];
    const rawAnswer = typeof src.answer === "string" && src.answer.trim() ? Number(src.answer) : src.answer;
    // drop blank choices but keep the answer pointing at the same choice
    rawChoices.slice(0, MAX_CHOICES).forEach((c, i) => {
      const v = str(c, MAX_CHOICE);
      if (!v) return;
      if (i === rawAnswer) answer = choices.length;
      choices.push(v);
    });
    if (choices.length < 2) return { ok: false, error: "ปรนัยต้องมีช้อยส์อย่างน้อย 2 ข้อ" };
    if (answer < 0) return { ok: false, error: "เลือกข้อที่ถูกก่อน (กดวงกลมหน้าช้อยส์)" };
  }
  const essayPrompt = str(src.essayPrompt, MAX_TEXT);
  if (type === "chain" && (!essayPrompt || !str(src.explain, MAX_TEXT))) {
    return { ok: false, error: "ใส่คำถามอธิบายและเกณฑ์ให้คะแนนให้ครบ" };
  }
  const game = parseGame(src.game);
  const guide = type === "mc" ? [] : sanitizeGuide(src.guide);
  return { ok: true, body: { cat, type, ...(type === "chain" ? { essayPrompt } : {}), ...(game ? { game } : {}), topic: str(src.topic, 80), text, choices, answer, explain: str(src.explain, MAX_TEXT), ...(guide.length ? { guide } : {}) } };
}

/** The wording + rubric. The guide is left out on purpose: editing only the guide keeps variants and choice pools. */
export function bodyOf(q: QuestionBody): QuestionBody {
  const game = parseGame(q.game);
  return { ...(q.type === "chain" ? { essayPrompt: q.essayPrompt || "" } : {}), ...(game ? { game } : {}), cat: q.cat, type: q.type, topic: q.topic || "", text: q.text, choices: [...(q.choices || [])], answer: q.answer ?? -1, explain: q.explain || "" };
}

/** True when two bodies ask the same thing — the game tag alone doesn't count as a change (keeps the choice pool and variants). */
export function sameContent(a: QuestionBody, b: QuestionBody): boolean {
  return JSON.stringify({ ...bodyOf(a), game: undefined }) === JSON.stringify({ ...bodyOf(b), game: undefined });
}

export function newQuestionId(now = Date.now()): string {
  return `u${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/* ---------------- AI ---------------- */

const reference = /(?:(?<!เกี่ยว|ขัด)ข้อ|ทั้ง|เฉพาะ)\s*[กขคงจฉ](?=$|[\s.,/+)]|และ|หรือ|ถูก|ผิด)|^[กขคงจฉ]\.?\s*(?:และ|หรือ|[+/])\s*[กขคงจฉ](?=$|[\s.])/;
const collective = /(?:ถูก|ผิด)(?:ทุกข้อ|ทั้งหมด)|ไม่มีข้อ(?:ไหน|ใด)?(?:ที่)?ถูก|ทุกข้อที่กล่าว|ทั้งหมดที่กล่าวมา/;
const joke = /^(?:สีกล่อง|กำหนดสีโปสเตอร์|ไม่มีประโยชน์)[.!]?$/;

export function lintQuestion(q: Pick<QuestionBody, "type" | "choices" | "answer">): string[] {
  if (q.type === "essay") return [];
  const issues: string[] = [];
  const choices = (q.choices ?? []).map(c => c.trim().replace(/\s+/g, " ").toLowerCase());
  if (choices.filter(Boolean).length < 4) issues.push("มีตัวเลือกไม่ครบ 4 ข้อ");
  if (new Set(choices).size !== choices.length) issues.push("มีตัวเลือกซ้ำกัน");
  if (!Number.isInteger(q.answer) || !choices[q.answer]) issues.push("เฉลยไม่ตรงกับตัวเลือก");
  if (choices.some(c => reference.test(c))) issues.push("อ้างถึงตัวเลือกอื่น เมื่อสลับลำดับจะผิดความหมาย");
  if (choices.some(c => collective.test(c.replace(/ /g, "")))) issues.push("มีตัวเลือกแบบถูกหรือผิดทุกข้อ");
  if (choices.some((c, i) => i !== q.answer && joke.test(c.replace(/ /g, "")))) issues.push("มีตัวลวงที่เดาออกง่ายเกินไป");
  return issues;
}

export const CHOICE_RULES = `- ปรนัยและขั้นเลือกของ chain ต้องมี 4 ตัวเลือก ถูกชัดเจนเพียงข้อเดียว
- ตัวลวงต้องเป็นความผิดพลาดที่พนักงานใหม่อาจทำจริง ห้ามใช้ตัวเลือกตลกหรือผิดชัดเจน
- ตัวเลือกยาวและละเอียดใกล้เคียงกัน ข้อถูกต้องไม่ยาวที่สุดหรือละเอียดที่สุด
- ระบบสลับลำดับตัวเลือก ห้ามอ้างถึงข้ออื่น เช่น ถูกเฉพาะข้อ ก. ทั้ง ก และ ค ห้ามใช้ถูกทุกข้อ ผิดทุกข้อ ไม่มีข้อถูก หรือคำที่มีความหมายเดียวกัน`;

export const SHOP_FACTS = `ข้อเท็จจริงของร้าน (ห้ามขัดกับข้อนี้):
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
- ร้านทั้ง 2 สาขาอยู่ในอาคาร ไม่โดนแดด ห้ามถามเรื่องแดด ความเสี่ยงจริงคือ บางแคมีบางจุดอยู่ใกล้แอร์ ต้องระวังน้ำแอร์หยดใส่สินค้าและการ์ด
- สาขาเสนาเฟสท์มีห้องเก็บของ ต้องจัดให้เรียบร้อยและเช็คเป็นประจำ
- ยกตัวอย่างการ์ดให้ใช้ชุดปัจจุบัน: Pokémon ชุด MA7 พายุคู่คลื่นพลัง (เช่น เมก้าเร็คควอซาex เมก้าลูคาริโอ Zex เมก้ากาเบรียส Zex ไรโคex) และ MA6 (เช่น เก็งกาex มิวทูex แบล็กกีex) · Lorcana ชุด Hyperia City และชุดใหม่ Into the Inkdark · Riftbound ใช้ชื่อแชมเปี้ยนจาก League of Legends เช่น Jinx Yasuo Ahri · Lorcana ใช้ชื่อตัวละครดิสนีย์ ห้ามแต่งชื่อการ์ดหรือชื่อชุดที่ไม่มีในรายการนี้
- ข้ออธิบายและ chain: explain เป็นเกณฑ์ให้คะแนน บรรทัดละข้อ "1) สิ่งที่คำตอบเต็มต้องมี (x คะแนน)" รวม 10 คะแนนสำหรับข้ออธิบาย หรือ 8 คะแนนสำหรับส่วนเขียนของ chain แล้วปิดด้วย "ไม่ได้คะแนน: ..." ห้ามแต่งนโยบาย ราคา ตัวเลขของร้านขึ้นเอง ใช้คำว่า "ตามขั้นตอนของร้าน" แทน`;

export const AI_RULES = `คุณช่วยร้าน Up Level (ร้านการ์ดเกม Pokémon TCG, Lorcana, Riftbound มี 2 สาขา บางแค และเสนาเฟสท์) ทำข้อสอบพนักงานหน้าร้าน
กฎ:
- ภาษาไทยง่าย ประโยคสั้น อ่านครั้งเดียวเข้าใจ ใช้คำที่พนักงานใช้จริง ศัพท์เกมใช้ภาษาอังกฤษได้ถ้าคนในวงการใช้แบบนั้น
- ข้อสอบเปิดหนังสือได้ เน้นเอาไปใช้จริงในงาน ไม่เน้นท่องจำ
- สมาชิกของร้านเป็นแบบชำระเงิน ห้ามเขียนให้เข้าใจว่าสมาชิกไม่ต้องจ่าย
- ห้ามใช้อีโมจิ ห้ามขึ้นต้นช้อยส์ด้วย ก. ข. ค. ง.
${CHOICE_RULES}
- ข้อสอบกติกาเกม/การ์ด ต้องบอกในโจทย์เสมอว่าเป็นเกมอะไร (Pokémon TCG / Disney Lorcana / Riftbound) และตั้ง game ให้ตรง (pokemon / lorcana / riftbound ข้อที่ไม่เกี่ยวกับเกมใดเกมหนึ่งใช้ general)
- Lorcana และ Riftbound ใช้ศัพท์เกมภาษาอังกฤษตามการ์ดจริงได้ (Lorcana เช่น ink, inkwell, quest, lore, exert, ready, challenge, Bodyguard, Evasive, Rush, Ward, Shift, Song / Riftbound: Champion, Legend, Rune, Battlefield, Unit, Gear, Spell, Might, Conquer, Hold, Showdown) ภาษาไทยส่วนอื่นเขียนปกติ
- หมวดกติกาเกม: ถามแค่กฎพื้นฐานที่ต้องสอนลูกค้าจนเล่นเป็น ใช้คำที่ผู้เล่นเข้าใจ ไม่ถามรายละเอียดที่อ่านจากหน้าการ์ดได้ ถ้าไม่แน่ใจกฎข้อไหน ให้ถามกฎพื้นฐานที่แน่ใจแทน
ส่งคำตอบด้วยเครื่องมือ save_question (ถ้าใช้เครื่องมือไม่ได้ ให้ตอบเป็น JSON อย่างเดียว ไม่มีข้อความอื่น) รูปแบบ {"text":"คำถาม","essayPrompt":"คำถามเขียนต่อเฉพาะ chain","choices":["..."],"answer":ตำแหน่งข้อถูกเริ่มที่0,"explain":"เหตุผลสั้นๆ","game":"pokemon|lorcana|riftbound|general","guide":["หัวข้อ (x คะแนน)"]}
ถ้าเป็นข้ออธิบาย ให้ choices เป็น [] answer เป็น -1 · ปรนัยให้ guide เป็น []
- ข้ออธิบาย: text เป็นสถานการณ์สั้นๆ แล้วถามหนึ่งคำถาม
- เลือกแล้วอธิบาย (chain): text เป็นสถานการณ์และคำถามปรนัย 4 ช้อยส์ (2 คะแนน) ใส่คำถามเขียนต่อใน essayPrompt
- ทั้งข้ออธิบายและ chain ถามเขียนสั้นๆ คำถามเดียว ลงท้าย "(ตอบอย่างน้อย N อย่าง)" แทน N ด้วยจำนวนจริง ห้ามมีรายการ ข้อย่อย ตัวอย่าง คำว่า "เช่น" วงเล็บอื่น หรือคำใบ้ในโจทย์
${SHOP_FACTS}
${GUIDE_RULE}`;

const TASKS: Record<AiKind, string> = {
  simple: "เขียนข้อนี้ใหม่ให้อ่านง่ายขึ้นและสั้นลง ความหมายและข้อที่ถูกเหมือนเดิม ปรับคำในช้อยส์ให้อ่านง่ายด้วย ถ้าเป็นข้ออธิบายหรือ chain ให้ถามเขียนคำถามเดียวตามรูปแบบ และตัดส่วนที่ใบ้คำตอบในคำถามออก (วงเล็บยกตัวอย่าง คำว่า เช่น ขั้นตอนที่บอกไว้) เกณฑ์ให้คะแนนคงเดิม",
  choices: "คงคำถามเดิม ปรับช้อยส์ผิดให้ดูเป็นไปได้จริงและยาวใกล้เคียงข้อถูก ถ้าข้อถูกยาวกว่าข้ออื่นให้ย่อลง ถ้ามีช้อยส์อ้างข้ออื่นให้เขียนเป็นเนื้อหาจริงแทน ข้อถูกยังถูกเหมือนเดิม",
  redo: "ออกข้อใหม่แทนข้อนี้ เรื่องเดียวกันหรือใกล้เคียง ไม่ซ้ำคำถามเดิม",
  add: "ออกข้อใหม่ 1 ข้อในหมวดที่กำหนด ไม่ซ้ำกับข้อที่มีอยู่แล้ว"
};

export const AI_LABEL: Record<AiKind, string> = { simple: "อ่านง่ายขึ้น", choices: "ปรับช้อยส์", redo: "ทำมาใหม่", add: "ข้อใหม่จาก AI" };

export function buildAiPrompt(kind: AiKind, base: QuestionBody, hint: string, existing: string[] = []): string {
  const parts = [AI_RULES, "", `งาน: ${TASKS[kind]}`];
  if (kind === "add") {
    parts.push(`หมวด: ${base.cat}${base.topic ? ` · หัวข้อ: ${base.topic}` : ""}${base.game ? ` · เกม: ${GAME_LABEL[base.game]} (game: ${base.game})` : ""} · ประเภท: ${base.type === "chain" ? "เลือกแล้วอธิบาย (chain)" : base.type === "mc" ? "ปรนัย" : "ข้ออธิบาย"}`);
    if (existing.length) parts.push("ข้อที่มีอยู่แล้วในหมวดนี้:", ...existing.slice(0, 20).map((t) => `- ${t}`));
  } else {
    parts.push(`ข้อเดิม (JSON): ${JSON.stringify(bodyOf(base))}`);
  }
  if (hint.trim()) parts.push(`คำสั่งเพิ่มจากผู้ใช้: ${hint.trim().slice(0, 300)}`);
  return parts.join("\n");
}

/** Tool the model must call — the API then returns the question as an object, so long essay rubrics with line breaks can't break the JSON. */
export const AI_TOOL = {
  name: "save_question",
  description: "ส่งข้อสอบที่เขียนเสร็จแล้ว",
  input_schema: {
    type: "object",
    properties: {
      text: { type: "string", description: "คำถาม" },
      choices: { type: "array", items: { type: "string" }, description: "ช้อยส์ (ข้ออธิบายให้เป็น [])" },
      answer: { type: "integer", description: "ตำแหน่งข้อถูกเริ่มที่ 0 (ข้ออธิบายให้เป็น -1)" },
      essayPrompt: { type: "string", description: "คำถามเขียนต่อสำหรับ chain" },
      explain: { type: "string", description: "เหตุผล หรือเกณฑ์ให้คะแนนของข้ออธิบาย" },
      game: { type: "string", enum: ["pokemon", "lorcana", "riftbound", "general"], description: "เกมที่ข้อนี้ถาม (ข้อที่ไม่เกี่ยวกับเกมใดเกมหนึ่งใช้ general)" },
      guide: { type: "array", items: { type: "string" }, description: "หัวข้อแนะนำการตอบของข้ออธิบาย/chain 2–4 หัวข้อ ไม่บอกคำตอบ ลงท้าย (x คะแนน) · ปรนัยให้เป็น []" }
    },
    required: ["text", "choices", "answer", "explain"]
  }
} as const;

/** Escapes raw line breaks/tabs that sit inside JSON strings (models often put real newlines in a multi-line rubric). */
function escapeRawControlChars(json: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (const ch of json) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      else if (ch === "\n") { out += "\\n"; continue; }
      else if (ch === "\r") continue;
      else if (ch === "\t") { out += "\\t"; continue; }
    } else if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

/** Validates the model's answer (a tool-call object, or text containing a JSON object) against the base question's type/category. */
export function parseAiReply(reply: string | Record<string, unknown>, base: QuestionBody): { ok: true; body: QuestionBody } | { ok: false; error: string } {
  let obj: Record<string, unknown>;
  if (typeof reply === "object" && reply) {
    obj = reply;
  } else {
    const text = String(reply || "");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return { ok: false, error: "AI ตอบรูปแบบไม่ถูก ลองอีกครั้ง" };
    const raw = text.slice(start, end + 1);
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      try {
        obj = JSON.parse(escapeRawControlChars(raw)) as Record<string, unknown>;
      } catch {
        return { ok: false, error: "AI ตอบรูปแบบไม่ถูก ลองอีกครั้ง" };
      }
    }
  }
  // the model sometimes writes "\n" as two characters inside a tool call — turn them back into real line breaks
  const unescape = (v: unknown) => (typeof v === "string" ? v.replace(/(?:\\r)?\\n/g, "\n") : v);
  obj = { ...obj, text: unescape(obj.text), essayPrompt: unescape(obj.essayPrompt), explain: unescape(obj.explain) };
  const res = sanitizeBody({ ...obj, cat: base.cat, type: base.type, topic: base.topic, game: parseGame(obj.game) ?? base.game });
  if (!res.ok) return { ok: false, error: `AI ตอบไม่ครบ (${res.error}) ลองอีกครั้ง` };
  const issues = lintQuestion(res.body);
  if (issues.length) return { ok: false, error: issues.join(" · ") };
  if (res.body.type === "mc") return res;
  // New written questions must come with a safe guide; a rewrite that keeps the rubric may keep the old guide.
  const guide = sanitizeGuide(res.body.guide);
  const asked = `${res.body.text}\n${res.body.essayPrompt ?? ""}`;
  if (!guideIssues(guide, res.body.explain, 0, asked).length) return res;
  const kept = sanitizeGuide(base.guide);
  if (kept.length && base.explain === res.body.explain && !guideIssues(kept, res.body.explain, 0, asked).length) return { ok: true, body: { ...res.body, guide: kept } };
  return { ok: false, error: `หัวข้อแนะนำการตอบใช้ไม่ได้ (${guideIssues(guide, res.body.explain, 0, asked).join(" · ")})` };
}

/** Splits an essay prompt into the scenario and its numbered sub-questions, so they can be shown as a list.
 *  Works for old one-line prompts ("... ตอบให้ครบ: 1) a 2) b") and the new multi-line format. Null when there's no list. */
export function splitEssay(text: string): { scenario: string; lead: string; points: string[] } | null {
  const src = String(text || "");
  const m = src.match(/ตอบให้ครบ\s*[:：]?/);
  let scenario: string;
  let rest: string;
  let lead = "ตอบให้ครบ";
  if (m && m.index !== undefined) {
    scenario = src.slice(0, m.index);
    rest = src.slice(m.index + m[0].length);
  } else {
    const first = src.search(/(?:^|\s)1\)\s/);
    if (first < 0) return null;
    scenario = src.slice(0, first);
    rest = src.slice(first);
    lead = "";
  }
  const points = rest
    .split(/(?:^|\s)\d\)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (points.length < 2) return null;
  return { scenario: scenario.trim(), lead, points };
}

/** Plain-text export of the questions, for pasting into Google Forms or a document. */
export function exportText(list: QuestionBody[]): string {
  const L = "กขคงจฉ";
  return list
    .map((q, i) => {
      const lines = [`${i + 1}. ${q.text}`];
      if (q.type !== "essay") q.choices.forEach((c, k) => lines.push(`   ${L[k]}. ${c}${k === q.answer ? "  [ถูก]" : ""}`));
      if (q.type === "chain") lines.push(q.essayPrompt || "");
      if (q.type !== "mc" && q.guide?.length) lines.push(`   ตอบให้ครอบคลุม: ${q.guide.join(" / ")}`);
      if (q.explain) lines.push(`   (${q.type === "mc" ? "เหตุผล" : "แนวคำตอบ"}: ${q.explain})`);
      return lines.join("\n");
    })
    .join("\n\n");
}

export const poolKeys = ["stems", "right", "wrong"] as const;
export const poolTarget = { stems: 5, right: 5, wrong: 20 };
export type PoolItems = Record<typeof poolKeys[number], string[]>;
export type ChoicePool = PoolItems & {
  /** optional families of wrong choices, see wrongGroups */
  groups?: string[][];
  status: "review" | "active";
  generatedAt: string;
  generatedBy: string;
  checkNote?: string;
  removed?: PoolItems;
};
export type PoolAction = "generate" | "active" | "review" | PoolItems;

export function poolItems(p: PoolItems): PoolItems {
  return { stems: p.stems, right: p.right, wrong: p.wrong };
}

export function poolKey(text: string) {
  return text.normalize().toLowerCase().replace(/[\s\u200b]+/g, "");
}

export function invalidPoolText(text: string) {
  const compact = poolKey(text);
  return !compact || text.length > 1500 || reference.test(text.trim()) ||
    /^(?:[กขคงจฉ][.)])|(?:ข้อ|ตัวเลือก|ช้อยส์)\s*(?:[A-Fa-fกขคงจฉ]|[1-6])(?=$|[\s.,)]|และ|หรือ)|ทุกข้อ(?:ถูก|ผิด)|(?:ถูก|ผิด)เฉพาะ[กขคงจฉ]|ไม่มีข้อ(?:ใด|ไหน)?(?:ที่)?ถูกต้อง/.test(text.trim()) ||
    collective.test(compact) || joke.test(compact) || /\p{Extended_Pictographic}/u.test(text);
}

export function lintPool(p: PoolItems): string[] {
  if (poolKeys.some(k => !Array.isArray(p[k]))) return ["ข้อมูลกองไม่ครบ"];
  const all = poolKeys.flatMap(k => p[k]);
  if (all.some(t => typeof t !== "string" || invalidPoolText(t))) return ["ตรวจข้อความว่าง ยาวเกิน หรืออ้างถึงช้อยส์อื่น"];
  return new Set(all.map(poolKey)).size === all.length ? [] : ["มีข้อความซ้ำกัน"];
}

/**
 * Wrong choices written as near misses of the right answer make the right answer the one every other
 * choice resembles, so it can be spotted without reading the question (blind test 17 Dec: 83%).
 * `groups[0]` holds near misses of the right answer, `groups[1..]` families of one other wrong idea.
 * A draw then shows the right answer + one near miss + two from one family: two pairs, no centre.
 * Only items still listed in `wrong` count, so an edit in the bank UI never resurrects a removed choice.
 */
export function wrongGroups(p: PoolItems & { groups?: unknown }) {
  if (!Array.isArray(p.groups) || p.groups.length < 3) return null;
  const live = new Set(p.wrong);
  const [near, ...alts] = p.groups.map(g => Array.isArray(g) ? g.filter((t): t is string => typeof t === "string" && live.has(t)) : []);
  const families = alts.filter(g => g.length >= 2);
  return near.length >= 2 && families.length >= 2 ? { near, families } : null;
}

export function usablePool(p: PoolItems) {
  return !lintPool(p).length && p.stems.length >= 3 && p.right.length >= 3 && p.wrong.length >= 10;
}
