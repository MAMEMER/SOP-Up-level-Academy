import { CHOICE_RULES, lintQuestion, bodyOf, type ExamQuestion, type QuestionVariant } from "./exam-bank.ts";
import { buildGradePrompt, chainCorrect, parseGradeReply, writtenMax, type Answer, type ExamAttempt, type SetQuestion } from "./exam-run.ts";

const model = "claude-sonnet-5-5";
type Schema = Record<string, unknown>;
type Ask = (prompt: string, properties: Schema, timeout: number, tokens?: number) => Promise<Record<string, unknown>>;

export const askExamAI: Ask = async (prompt, properties, timeout, tokens = 1800) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw Error("missing AI key");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(timeout),
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model, max_tokens: tokens, tool_choice: { type: "auto" },
      tools: [{ name: "save_result", input_schema: { type: "object", properties, required: Object.keys(properties) } }],
      messages: [{ role: "user", content: prompt }]
    })
  });
  if (!res.ok) throw Error("AI unavailable");
  const data = await res.json() as { stop_reason: string; content: { type: string; input?: Schema; text?: string }[] };
  if (data.stop_reason === "max_tokens") throw Error("incomplete");
  const input = data.content.find(c => c.type === "tool_use")?.input;
  if (input) return input;
  const text = data.content.filter(c => c.type === "text").map(c => c.text).join("");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
};

const string = { type: "string" };
export async function gradeOne(q: SetQuestion, value: Answer | undefined, ask = askExamAI, until = Date.now() + 26000) {
  const answer = typeof value === "object" ? value.essay : typeof value === "string" ? value : "";
  if (!answer.trim()) return { ok: true as const, score: 0, reason: "ไม่ได้ตอบ" };
  const right = chainCorrect(q, value);
  const prompt = buildGradePrompt(q, answer, right, typeof value === "object" ? q.choices[value.choice] : "");
  for (let i = 0; i < 2; i++) {
    const timeout = Math.min(12500, until - Date.now());
    if (timeout <= 0) break;
    try {
      const raw = await ask(prompt, { score: { type: "number" }, reason: string }, timeout);
      if (typeof raw.score !== "number" || typeof raw.reason !== "string") continue;
      const result = parseGradeReply(JSON.stringify({ score: raw.score, reason: raw.reason.replaceAll("\\n", "\n") }), writtenMax(q.type, right));
      if (result.ok && result.reason) return result;
    } catch { /* retry once within the submission budget */ }
  }
  return { ok: false as const, error: "รอแอดมินตรวจ" };
}

export async function gradeWritten(questions: SetQuestion[], answers: ExamAttempt["answers"], ask = askExamAI) {
  const queue = questions.filter(q => q.type !== "mc");
  const grades: ExamAttempt["grades"] = {};
  const until = Date.now() + 26000;
  async function worker() {
    for (let q = queue.shift(); q; q = queue.shift()) {
      const result = await gradeOne(q, answers[q.qid], ask, until);
      if (result.ok) grades[q.qid] = {
        score: result.score, note: "", by: "AI", at: new Date().toISOString(),
        aiScore: result.score, aiNote: result.reason
      };
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return grades;
}

const clean = (v: unknown) => typeof v === "string" ? v.replaceAll("\\n", "\n").trim() : "";
export async function generateVariants(q: ExamQuestion, ask = askExamAI): Promise<QuestionVariant[]> {
  const original = JSON.stringify(bodyOf(q));
  const properties = { text: string, choices: { type: "array", items: string }, ...(q.type === "chain" ? { essayPrompt: string } : {}) };
  const request = () => ask(`${CHOICE_RULES}
เขียนคำถามภาษาไทยใหม่ 3 แบบ ใช้ save_result หรือ JSON {variants:[...]} เท่านั้น
เปลี่ยนสำนวนสถานการณ์ คำถาม และทุกตัวเลือกทั้งถูกและผิด ปรับบางข้อยาวขึ้นบางข้อสั้นลง อย่าให้ความยาวบอกเฉลย
คงความหมาย จำนวนที่ขอ ลำดับตัวเลือก และตำแหน่งคำตอบเดิม (เริ่มที่ 0) ห้ามใบ้เฉลย ห้ามใช้อีโมจิ
ข้อเขียนใช้ choices=[] ส่วน chain เขียน essayPrompt ใหม่ด้วย ใช้เกณฑ์เดิม
ต้นฉบับ ${original}`, { variants: { type: "array", items: { type: "object", properties, required: Object.keys(properties) } } }, 35000, 6000);
  let raw = await request();
  const invalid = (v: { choices?: unknown }) => lintQuestion({
    ...q, choices: Array.isArray(v?.choices) ? v.choices.map(clean) : []
  }).length > 0;
  if (Array.isArray(raw.variants) && raw.variants.some(invalid)) raw = await request();
  if (!Array.isArray(raw.variants)) return [];
  const seen = new Set([q.text, ...(q.variants ?? []).map(v => v.text)]);
  const checked = await Promise.all(raw.variants.slice(0, 3).map(async v => {
    if (!v || invalid(v)) return null;
    const text = clean(v?.text);
    const choices: string[] = Array.isArray(v?.choices) ? v.choices.map(clean) : [];
    const essayPrompt = clean(v?.essayPrompt);
    if ((v.answer !== undefined && v.answer !== q.answer) || !text || text.length > 1500 || seen.has(text) || choices.length !== q.choices.length ||
        choices.some((c, i) => !c || c.length > 400 || c === q.choices[i]) || new Set(choices).size !== choices.length ||
        (q.type === "chain" && (!essayPrompt || essayPrompt === q.essayPrompt || essayPrompt.length > 1500))) return null;
    seen.add(text);
    const variant = { text, choices, ...(q.type === "chain" ? { essayPrompt } : {}) };
    try {
      const check = await ask(`ตรวจอิสระ ตอบ JSON {"valid":true} เฉพาะเมื่อความหมายสถานการณ์ คำถาม เกณฑ์ และตัวเลือกทุกตำแหน่งไม่เปลี่ยน
ถ้ามีช้อยส์ เฉลยเดิม (เริ่มที่ 0) ต้องถูกเพียงข้อเดียว เดาจากความยาวไม่ได้ ถ้าไม่แน่ใจตอบ false
ต้นฉบับและเฉลย ${original}\nแบบใหม่ ${JSON.stringify(variant)}`, { valid: { type: "boolean" } }, 18000);
      if (check.valid === true) return { ...variant, source: model, at: new Date().toISOString() };
    } catch { /* unverified variants must never enter a draw */ }
    return null;
  }));
  return checked.filter(v => v !== null);
}
