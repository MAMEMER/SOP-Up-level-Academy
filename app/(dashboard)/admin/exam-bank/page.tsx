import { generatePool, itemsSchema } from "../../../../lib/exam-pool-ai.ts";
import { askExamAI, generateVariants } from "../../../../lib/exam-ai.ts";
import { checkImportedVariants, pendingVariantChecks, variantCheckCount, VARIANT_CHECK_CHUNK } from "../../../../lib/exam-variant-check.ts";
import { ExamVariantCheck, type VariantCheckResult } from "../../../../components/ExamVariantCheck.tsx";
import { runGuideBatch, sanitizeGuide, type GuideBatchResult } from "../../../../lib/exam-guide.ts";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canWrite, requireUser } from "../../../../lib/auth.ts";
import {
  bodyOf, lintPool, parseGame, sameContent, usablePool, type PoolAction,
  AI_TOOL,
  buildAiPrompt,
  lintQuestion,
  newQuestionId,
  parseAiReply,
  sanitizeBody,
  type AiKind,
  type ExamQuestion,
  type QuestionBody
} from "../../../../lib/exam-bank.ts";
import { ExamImport } from "../../../../components/ExamImport.tsx";
import { ExamFileImport } from "../../../../components/ExamFileImport.tsx";
import { MAX_IMPORT_BYTES, type FileImportResult } from "../../../../lib/exam-file-import.ts";
import { gunzipSync } from "node:zlib";
import { importFile, importReviewed, fetchQuestion, fetchQuestions, importSeed, saveQuestion } from "../../../../lib/exam-bank-store.ts";
import { ExamBank } from "../../../../components/ExamBank.tsx";

// คลังข้อสอบพนักงาน — แชมป์กับเนมแก้ร่วมกัน. เห็นเฉพาะแอดมิน. ไม่ผูก KPI / เงินเดือน.

export type BankResult = { ok: true; question: ExamQuestion } | { ok: false; error: string };
export type AiResult = { ok: true; body: QuestionBody } | { ok: false; error: string };

type Editor = { ok: true; by: string } | { ok: false; error: string };

async function editor(): Promise<Editor> {
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  return { ok: true, by: user.actualName || user.actualEmail || "แอดมิน" };
}

async function reviewedAction(token?: string) {
  "use server";
  const who = await editor();
  if (!who.ok) return { error: who.error };
  try {
    return await importReviewed(who.by, token);
  } catch (error) {
    console.error("exam import", error);
    return { error: "ดำเนินการไม่สำเร็จ กรุณาตรวจยอดอีกครั้ง" };
  }
}

async function fileImportAction(form: FormData): Promise<FileImportResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { error: who.error };
  const file = form.get("file");
  const token = form.get("token");
  if (!(file instanceof Blob)) return { error: "เลือกไฟล์ก่อน" };
  let raw: string;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const plain = form.get("gzip") === "1" ? gunzipSync(bytes, { maxOutputLength: MAX_IMPORT_BYTES + 1 }) : bytes;
    if (plain.length > MAX_IMPORT_BYTES) return { error: "ไฟล์ใหญ่เกิน 5 MB" };
    raw = plain.toString("utf8");
  } catch {
    return { error: "อ่านไฟล์ไม่ได้ หรือไฟล์ใหญ่เกิน 5 MB" };
  }
  try {
    return await importFile(who.by, raw, typeof token === "string" && token ? token : undefined);
  } catch (error) {
    console.error("exam file import", error);
    return { error: "ดำเนินการไม่สำเร็จ กรุณาตรวจยอดอีกครั้ง" };
  }
}

async function saveAction(id: string | null, payload: string): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { ok: false, error: who.error };
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const res = sanitizeBody(raw);
  if (!res.ok) return res;
  const now = new Date().toISOString();
  try {
    const cur = id ? await fetchQuestion(id) : null;
    if (id && !cur) return { ok: false, error: "ไม่พบข้อนี้ อาจถูกลบไปแล้ว" };
    const unchanged = cur && sameContent(cur, res.body);
    const question: ExamQuestion = cur
      ? { ...cur, game: undefined, ...res.body, guide: res.body.guide, pool: unchanged ? cur.pool : undefined, variants: unchanged ? cur.variants ?? [] : [], note: "", prev: bodyOf(cur), by: who.by, updatedAt: now }
      : { ...res.body, id: newQuestionId(), status: (raw as { review?: boolean }).review === true ? "review" : "use", seq: Date.now(), note: "", by: who.by, updatedAt: now };
    await saveQuestion(question, cur?.updatedAt);
    return { ok: true, question };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function statusAction(id: string, status: "use" | "drop"): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { ok: false, error: who.error };
  try {
    const cur = await fetchQuestion(id);
    if (!cur) return { ok: false, error: "ไม่พบข้อนี้" };
    const question: ExamQuestion = { ...cur, status: status === "drop" ? "drop" : "use", by: who.by, updatedAt: new Date().toISOString() };
    await saveQuestion(question, cur?.updatedAt);
    return { ok: true, question };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function undoAction(id: string): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { ok: false, error: who.error };
  try {
    const cur = await fetchQuestion(id);
    if (!cur?.prev) return { ok: false, error: "ไม่มีฉบับก่อนหน้าให้ย้อน" };
    const question: ExamQuestion = { ...cur, game: undefined, ...cur.prev, pool: undefined, variants: [], prev: bodyOf(cur), note: "", by: who.by, updatedAt: new Date().toISOString() };
    await saveQuestion(question, cur?.updatedAt);
    return { ok: true, question };
  } catch {
    return { ok: false, error: "ย้อนไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function importAction(): Promise<{ ok: true; added: number; questions: ExamQuestion[] } | { ok: false; error: string }> {
  "use server";
  const who = await editor();
  if (!who.ok) return { ok: false, error: who.error };
  try {
    const added = await importSeed(who.by);
    return { ok: true, added, questions: await fetchQuestions() };
  } catch {
    return { ok: false, error: "นำเข้าไม่สำเร็จ ลองอีกครั้ง" };
  }
}

// AI calls cost money: admin-only, and capped per person per 10 minutes on each server instance.
const aiHits = new Map<string, number[]>();
function aiLimited(key: string, max = 40): boolean {
  const now = Date.now();
  const recent = (aiHits.get(key) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  aiHits.set(key, recent);
  return recent.length > max;
}

export const maxDuration = 300;

async function poolAction(id: string, version: string, action: PoolAction): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  const stale = { ok: false as const, error: "ข้อมูลเปลี่ยนแล้ว โหลดหน้าใหม่อีกครั้ง" };
  try {
    if (typeof id !== "string" || !id || id.includes("/") || typeof version !== "string") return stale;
    const cur = await fetchQuestion(id);
    if (!cur || cur.updatedAt !== version || cur.type !== "mc") return stale;
    let pool = cur.pool;
    if (action === "generate") {
      if (pool) return stale;
      if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI" };
      if (aiLimited(`pool:${who.by}:${id}`)) return { ok: false, error: "ใช้ AI ถี่เกิน" };
      pool = await generatePool(cur, who.by);
    } else {
      if (!pool) return stale;
      if (action === "active" || action === "review") {
        if (action === "active" && !usablePool(pool)) return { ok: false, error: "ตรวจข้อความและจำนวนขั้นต่ำก่อนอนุมัติ" };
        pool = { ...pool, status: action };
      } else {
        const parsed = itemsSchema.safeParse(action);
        if (!parsed.success) return { ok: false, error: "ข้อมูลกองไม่ถูกต้อง" };
        const issues = lintPool(parsed.data);
        if (issues.length) return { ok: false, error: issues.join(" · ") };
        pool = { ...pool, ...parsed.data, status: "review" };
      }
    }
    const question = { ...cur, pool, by: who.by, updatedAt: new Date().toISOString() };
    await saveQuestion(question, version);
    return { ok: true, question };
  } catch (error) {
    console.error("poolAction failed", action, id, error);
    const detail = error instanceof Error ? error.message.slice(0, 160) : "";
    return { ok: false, error: `บันทึกกองไม่สำเร็จ โหลดใหม่แล้วลองอีกครั้ง${detail ? ` (${detail})` : ""}` };
  }
}

async function variantsAction(id: string, version: string, action: "generate" | "bulk" | number): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  const stale = { ok: false as const, error: "ข้อมูลเปลี่ยนแล้ว โหลดหน้าใหม่อีกครั้ง" };
  try {
    if (typeof id !== "string" || id.includes("/")) return stale;
    const cur = await fetchQuestion(id);
    if (!cur || cur.updatedAt !== version) return stale;
    let variants = cur.variants ?? [];
    if (typeof action === "number") {
      if (!Number.isInteger(action) || !variants[action]) return stale;
      variants = variants.filter((_, i) => i !== action);
    } else {
      if (action === "bulk" && (cur.status !== "use" || variants.length)) return stale;
      if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI" };
      if (action !== "bulk" && action !== "generate") return stale;
      if (aiLimited(action === "bulk" ? `bulk:${who.by}:${id}` : who.by)) return { ok: false, error: "ใช้ AI ถี่เกิน รอสักครู่แล้วลองใหม่" };
      const fresh = await generateVariants(cur);
      if (!fresh.length) return { ok: false, error: "ไม่มีแบบที่ผ่านการตรวจ" };
      variants = [...variants, ...fresh];
    }
    const question = { ...cur, variants, updatedAt: new Date().toISOString(), by: who.by };
    await saveQuestion(question, version);
    return { ok: true, question };
  } catch {
    return { ok: false, error: "อัปเดตแบบอื่นไม่สำเร็จ ลองโหลดใหม่" };
  }
}

// ตรวจแบบอื่นที่นำเข้า: ทีละ 10 ข้อต่อการเรียก. ข้อที่ตรวจแล้วไม่ค้างในรายการ จึงกดใหม่แล้วทำต่อจากที่ค้างได้เสมอ.
async function variantCheckAction(mode: "count" | "run", after = ""): Promise<VariantCheckResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { error: who.error };
  try {
    const bank = await fetchQuestions();
    if (mode === "count") return variantCheckCount(bank);
    if (mode !== "run" || typeof after !== "string") return { error: "คำสั่งไม่ถูกต้อง" };
    if (!process.env.ANTHROPIC_API_KEY) return { error: "ยังไม่ได้ตั้งค่า AI" };
    const pending = pendingVariantChecks(bank, after);
    const chunk = pending.slice(0, VARIANT_CHECK_CHUNK);
    let checked = 0, removed = 0, failed = 0;
    const queue = [...chunk];
    async function worker() {
      for (let q = queue.shift(); q; q = queue.shift()) {
        try {
          const res = await checkImportedVariants(q, askExamAI, new Date().toISOString());
          await saveQuestion({ ...res.question, by: who.ok ? who.by : q.by, updatedAt: new Date().toISOString() }, q.updatedAt);
          checked++;
          removed += res.removed;
        } catch (error) {
          console.error("variant check", q.id, error);
          failed++;
        }
      }
    }
    await Promise.all(Array.from({ length: 5 }, worker));
    const next = chunk.length && pending.length > chunk.length ? chunk[chunk.length - 1].id : null;
    return { checked, removed, failed, next, remaining: next ? pending.length - chunk.length : 0 };
  } catch (error) {
    console.error("variant check", error);
    return { error: "ตรวจไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function aiAction(kind: AiKind, basePayload: string, hint: string): Promise<AiResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return { ok: false, error: who.error };
  if (!["simple", "choices", "redo", "add"].includes(kind)) return { ok: false, error: "คำสั่งไม่ถูกต้อง" };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI บนเซิร์ฟเวอร์" };
  if (aiLimited(who.by)) return { ok: false, error: "ใช้ AI ถี่เกิน รอสักครู่แล้วลองใหม่" };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(basePayload) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const base: QuestionBody = {
    cat: String(raw.cat || ""),
    type: raw.type === "chain" || raw.type === "essay" ? raw.type : "mc",
    essayPrompt: String(raw.essayPrompt || "").slice(0, 1500),
    topic: String(raw.topic || "").slice(0, 80),
    text: String(raw.text || "").slice(0, 1500),
    choices: Array.isArray(raw.choices) ? raw.choices.map(String).slice(0, 6) : [],
    answer: Number(raw.answer ?? -1),
    explain: String(raw.explain || "").slice(0, 1500),
    game: parseGame(raw.game),
    guide: sanitizeGuide(raw.guide)
  };
  return generateQuestion(key, kind, base, hint);
}

export type GuideResult = ({ ok: true } & GuideBatchResult) | { ok: false; error: string };

/** One chunk (≤5 questions) of "สร้างหัวข้อแนะนำการตอบ". The page calls it again until remaining is 0; saved guides persist, so re-running resumes. */
async function guideAction(skip: string[]): Promise<GuideResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI" };
  // ≤5 AI questions per call; a full bank of ~300 written questions is ~60 calls
  if (aiLimited(`guide:${who.by}`, 120)) return { ok: false, error: "ใช้ AI ถี่เกิน รอสักครู่แล้วกดอีกครั้ง ระบบทำต่อจากที่ค้างไว้" };
  try {
    const list = await fetchQuestions();
    const ids = Array.isArray(skip) ? skip.filter((id): id is string => typeof id === "string").slice(0, 2000) : [];
    const res = await runGuideBatch({ list, skip: ids, ask: askExamAI, save: saveQuestion, by: who.by });
    return { ok: true, ...res };
  } catch (error) {
    console.error("guideAction", error);
    return { ok: false, error: "สร้างหัวข้อไม่สำเร็จ กดอีกครั้ง ระบบทำต่อจากที่ค้างไว้" };
  }
}

async function rewriteAction(id: string, version: string): Promise<BankResult> {
  "use server";
  const who = await editor();
  if (!who.ok) return who;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "ยังไม่ได้ตั้งค่า AI" };
  if (typeof id !== "string" || !id || id.includes("/")) return { ok: false, error: "รหัสข้อไม่ถูกต้อง" };
  const cur = await fetchQuestion(id);
  if (!cur || cur.updatedAt !== version || cur.status !== "use" || !lintQuestion(cur).length)
    return { ok: false, error: "ข้อสอบเปลี่ยนแล้ว" };
  if (aiLimited(`rewrite:${who.by}:${id}`)) return { ok: false, error: "ใช้ AI ถี่เกิน" };
  const result = await generateQuestion(key, "redo", bodyOf(cur), lintQuestion(cur).join(" · "));
  if (!result.ok) return result;
  const question: ExamQuestion = {
    ...result.body, id: newQuestionId(), rewriteOf: id, status: "review", seq: Date.now(),
    note: "", by: who.by, updatedAt: new Date().toISOString()
  };
  try {
    await saveQuestion(question);
    return { ok: true, question };
  } catch {
    return { ok: false, error: "บันทึกข้อที่เขียนใหม่ไม่สำเร็จ ลองอีกครั้ง" };
  }
}

async function generateQuestion(key: string, kind: AiKind, base: QuestionBody, hint: string, retry = true): Promise<AiResult> {
  let existing: string[] = [];
  if (kind === "add") {
    existing = (await fetchQuestions().catch(() => []))
      .filter((q) => q.cat === base.cat && q.status !== "drop")
      .slice(-20)
      .map((q) => q.text);
  }
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        // Thai essay scenario + 10-point rubric runs well past 1200 tokens; a cut-off reply was the "AI ตอบรูปแบบไม่ถูก" error
        max_tokens: 4000,
        tools: [AI_TOOL],
        // "auto", not a forced tool: forced tool_choice is rejected when the model thinks by default; the text fallback still parses
        tool_choice: { type: "auto" },
        messages: [{ role: "user", content: buildAiPrompt(kind, base, String(hint || ""), existing) }]
      })
    });
    if (!res.ok) {
      console.error("exam-bank AI", res.status, (await res.text().catch(() => "")).slice(0, 500));
      return { ok: false, error: "AI ใช้ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง" };
    }
    const data = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string; input?: Record<string, unknown> }[] };
    if (data.stop_reason === "max_tokens") return { ok: false, error: "AI เขียนยาวเกินไป ลองอีกครั้ง หรือบอกให้สั้นลง" };
    const call = (data.content || []).find((c) => c.type === "tool_use" && c.input);
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
    const result = parseAiReply(call?.input ?? text, base);
    if (!result.ok && retry) return generateQuestion(key, kind, base, `แก้ไข: ${result.error} ${hint}`, false);
    return result;
  } catch (e) {
    console.error("exam-bank AI", e);
    return { ok: false, error: "AI ใช้ไม่ได้ตอนนี้ ลองใหม่อีกครั้ง" };
  }
}

export default async function ExamBankPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const questions = await fetchQuestions().catch(() => []);

  return (
    <main className="page staff-eval exam-bank">
      <Link href="/" className="back-link">← กลับ Dashboard</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">คลังข้อสอบพนักงาน</p>
          <h2>คลังข้อสอบ</h2>
          <p><Link href="/admin/exam-sets" className="btn-soft">สร้างชุดข้อสอบออนไลน์ / ตรวจข้อสอบ</Link></p>
          <p>แก้ข้อสอบร่วมกันได้ ทุกการแก้บันทึกเข้าระบบทันที · พิมพ์แก้เอง หรือให้ AI ช่วยเขียนให้อ่านง่าย ปรับช้อยส์ ทำข้อใหม่ · แบบอื่นที่ AI ตรวจผ่านจะบันทึกทันที</p>
        </div>
      </section>
      {canWrite(user) && <ExamImport run={reviewedAction} />}
      {canWrite(user) && <ExamVariantCheck run={variantCheckAction} />}
      {canWrite(user) && <ExamFileImport run={fileImportAction} />}
      <ExamBank
        initial={questions}
        canSave={canWrite(user)}
        save={saveAction}
        setStatus={statusAction}
        undo={undoAction}
        importSeed={importAction}
        poolAction={poolAction}
        variants={variantsAction}
        rewrite={rewriteAction}
        guides={guideAction}
        ai={aiAction}
      />
    </main>
  );
}
