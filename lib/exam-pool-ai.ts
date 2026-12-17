import { z } from "zod";
import { askExamAI } from "./exam-ai.ts";
import {
  SHOP_FACTS, invalidPoolText, poolKey, poolKeys, poolTarget,
  type ChoicePool, type ExamQuestion, type PoolItems
} from "./exam-bank.ts";

const strings = z.array(z.string()).max(60);
export const itemsSchema = z.object({ stems: strings, right: strings, wrong: strings });
const indices = z.array(z.number().int().nonnegative());
const checkSchema = z.object({ bad_right: indices, bad_wrong: indices, bad_stems: indices, note: z.string().max(2000) });
const list = { type: "array", items: { type: "string" } };
const flags = { type: "array", items: { type: "integer" } };

function generatePrompt(q: ExamQuestion) {
  return `${SHOP_FACTS}

งาน: แปลงข้อสอบปรนัยข้อนี้เป็น "กองช้อยส์" สำหรับสุ่มออกข้อสอบ ทุกรอบระบบจะหยิบโจทย์ 1 แบบ ช้อยส์ถูก 1 แบบ ช้อยส์ผิด 3 แบบ แล้วสลับตำแหน่ง
ต้องการ:
- stems: โจทย์ 5 แบบ ถามสิ่งเดียวกันทุกแบบ (บางแบบเป็นคำถามตรง บางแบบเล่าสถานการณ์สั้นๆ ในร้าน) ห้ามใบ้คำตอบ
- right: ช้อยส์ถูก 5 แบบ ต้องถูกกับโจทย์ทุกแบบ แต่ละแบบพูดคนละแง่ของคำตอบที่ถูก (ไม่ใช่แค่เปลี่ยนคำ) และไม่มีแบบไหนผิดได้ในบางกรณี
- wrong: ช้อยส์ผิด 20 แบบ ผิดชัดกับโจทย์ทุกแบบ แต่ฟังดูเป็นไปได้ เป็นสิ่งที่พนักงานใหม่อาจเข้าใจผิดหรือเผลอทำจริง มีทั้งแบบหละหลวมเกินไปและเข้มงวดเกินไป ห้ามช้อยส์ตลก ไร้สาระ หรือผิดแบบเห็นทันที ห้ามซ้ำความหมายกัน
- ทุกช้อยส์ยาวพอๆ กัน (ประมาณ 1 ประโยค 10-25 คำ) ช้อยส์ถูกห้ามยาวหรือละเอียดกว่าช้อยส์ผิดอย่างเห็นได้ชัด
- ห้ามให้คำเด็ดขาดเป็นตัวบอกว่าข้อไหนผิด: คำอย่าง อย่างเดียว เท่านั้น ห้าม ไม่ต้อง ไม่จำเป็น ทันที ทุกครั้ง ทั้งหมด เลย เสมอ แน่นอน ปฏิเสธ ช้อยส์ผิดส่วนใหญ่ (อย่างน้อย 15 จาก 20) ต้องไม่มีคำพวกนี้ ให้ผิดที่เนื้อหา เช่น ทำผิดขั้นตอน ผิดลำดับ ผิดคน ผิดช่องทาง ผิดตัวเลข ไม่ใช่ผิดเพราะพูดแรง
- ห้ามช้อยส์ที่อ้างถึงช้อยส์อื่น เช่น "ถูกเฉพาะข้อ ก." "ถูกทุกข้อ" "ไม่มีข้อถูก"
- ภาษาไทยธรรมดา ถูกต้อง ห้ามอีโมจิ
ตอบเป็น JSON อย่างเดียว: {"stems":[5],"right":[5],"wrong":[20]}

ข้อสอบต้นฉบับ (เฉลยคือ index ${q.answer}):
${JSON.stringify({ text: q.text, choices: q.choices })}`;
}

function checkPrompt(p: PoolItems) {
  return `ตรวจกองช้อยส์ของข้อสอบพนักงานร้านการ์ดเกม อย่างเข้มงวด
โจทย์ทุกแบบ: ${JSON.stringify(p.stems)}
ช้อยส์ที่ตั้งใจให้ถูก: ${JSON.stringify(p.right)}
ช้อยส์ที่ตั้งใจให้ผิด: ${JSON.stringify(p.wrong)}
หาว่า: (1) ช้อยส์ "ถูก" ตัวไหนอาจผิดหรือไม่ตอบโจทย์บางแบบ (2) ช้อยส์ "ผิด" ตัวไหนอาจถูก หรือพนักงานที่ดีอาจเลือกได้อย่างมีเหตุผล (3) โจทย์แบบไหนถามคนละเรื่องกับแบบอื่น
ตอบเป็น JSON อย่างเดียว: {"bad_right":[index],"bad_wrong":[index],"bad_stems":[index],"note":"ภาษาไทยสั้นๆ"}`;
}

export async function generatePool(q: ExamQuestion, by: string, ask = askExamAI): Promise<ChoicePool> {
  const kept: PoolItems = { stems: [], right: [], wrong: [] };
  const removed: PoolItems = { stems: [], right: [], wrong: [] };
  const notes: string[] = [];
  const seen = new Set<string>();
  const started = Date.now();
  for (let round = 0; round < 2; round++) {
    // The server action has 300s; only top up when a second round still fits.
    if (round && Date.now() - started > 90000) break;
    const missing = Object.fromEntries(poolKeys.map(k => [k, poolTarget[k] - kept[k].length]));
    if (!Object.values(missing).some(Boolean)) break;
    const extra = round ? `\nรอบเติม ส่งเฉพาะรายการใหม่ตามจำนวนที่ขาด ${JSON.stringify(missing)} ห้ามซ้ำกับกองนี้ ${JSON.stringify(kept)} หรือรายการที่ตัดออก ${JSON.stringify(removed)}` : "";
    // Thai text is token-heavy: 30 strings overflow one reply, so stems+right and wrong are asked in parallel.
    const [head, tail] = await Promise.all([
      ask(generatePrompt(q) + extra + "\nรอบนี้ส่งเฉพาะ stems และ right (wrong ให้เป็น [])", { stems: list, right: list, wrong: list }, 150000, 12000),
      ask(generatePrompt(q) + extra + "\nรอบนี้ส่งเฉพาะ wrong (stems และ right ให้เป็น [])", { stems: list, right: list, wrong: list }, 150000, 12000)
    ]);
    const first = itemsSchema.parse(head), second = itemsSchema.parse(tail);
    const batch = { stems: first.stems, right: first.right, wrong: second.wrong };
    // Check replacements alongside retained items so every new combination is covered.
    const combined = { ...kept };
    for (const k of poolKeys) combined[k] = [...kept[k], ...batch[k].map(t => t.replaceAll("\\n", "\n").trim())];
    const check = checkSchema.parse(await ask(checkPrompt(combined), {
      bad_right: flags, bad_wrong: flags, bad_stems: flags, note: { type: "string" }
    }, 60000, 4000));
    notes.push(check.note);
    for (const k of poolKeys) {
      const bad = check[`bad_${k}`];
      if (bad.some(i => i >= combined[k].length)) throw Error("invalid checker index");
      const previous = kept[k].length;
      kept[k] = combined[k].filter((t, i) => {
        const key = poolKey(t);
        const reject = bad.includes(i) || invalidPoolText(t) || (i >= previous && seen.has(key));
        seen.add(key);
        if (reject) removed[k].push(t);
        return !reject;
      }).slice(0, poolTarget[k]);
    }
  }
  return { ...kept, removed, checkNote: notes.join(" · "), generatedBy: by, generatedAt: new Date().toISOString(), status: "review" };
}
