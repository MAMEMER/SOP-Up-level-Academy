// นำเข้าไฟล์ข้อสอบ (JSON) ที่เจ้าของตรวจแล้ว — ใช้ซ้ำได้ทุกไฟล์ (ต่างจากปุ่ม 15 ธ.ค. ที่ผูกกับไฟล์เดียว).
// Pure: the store reads the bank, calls planFileImport, previews the summary, then writes `writes` on confirm.
// Idempotent by `importVersion` inside the file: every question it touches remembers the version in `importVersions`.
import { z } from "zod";
import {
  EXAM_CATS, bodyOf, invalidPoolText, lintPool, lintQuestion, sameContent, sanitizeBody, usablePool,
  type ExamQuestion, type PoolItems, type QuestionBody
} from "./exam-bank.ts";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const text = z.string().max(6000);
const game = z.enum(["pokemon", "lorcana", "riftbound", "general"]);
const pool = z.object({
  stems: z.array(text).max(50), right: z.array(text).max(50), wrong: z.array(text).max(200),
  groups: z.array(z.array(text).max(60)).max(12).optional()
}).strict();
type ImportPool = PoolItems & { groups?: string[][] };
const rubric = z.union([z.string().max(6000), z.array(text).max(30)]);

const updateSchema = z.object({
  id: z.string().min(1).max(80),
  text: text.optional(),
  choices: z.array(text).max(6).optional(),
  answer: z.number().int().min(0).max(5).optional(),
  game: game.optional(),
  pool: pool.optional(),
  poolStatus: z.enum(["active", "review"]).optional()
}).strict();

const createSchema = z.object({
  newId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/, "newId ใช้ได้แค่ A-Z a-z 0-9 _ - ยาวไม่เกิน 80"),
  cat: z.enum(EXAM_CATS),
  type: z.enum(["mc", "essay", "chain"]),
  game: game.optional(),
  topic: z.string().max(80).optional(),
  text,
  choices: z.array(text).max(6).optional(),
  answer: z.number().int().min(0).max(5).optional(),
  explain: text.optional(),
  essayPrompt: text.optional(),
  rubric: rubric.optional(),
  pool: pool.optional(),
  status: z.enum(["active", "review"])
}).strict();

const fileSchema = z.object({
  importVersion: z.string().trim().min(1).max(80),
  note: z.string().max(500).optional(),
  updates: z.array(z.unknown()).max(2000).optional(),
  create: z.array(z.unknown()).max(2000).optional()
});

export type FileImportSummary = {
  version: string;
  note: string;
  total: number;
  updated: number;
  created: number;
  pools: number;
  already: number;
  unknown: string[];
  invalid: { ref: string; reason: string }[];
};
export type FileImportResult = { error: string } | { summary: FileImportSummary; token: string | null };

/** zod issues → one short Thai-friendly line */
function issueText(error: z.ZodError) {
  return error.issues.slice(0, 3).map(i => `${i.path.join(".") || "ข้อมูล"}: ${i.message}`).join(" · ");
}

/** Pool items cleaned the same way as the 15-Dec import, then checked with lintPool. */
function checkPool(p: ImportPool): { ok: true; pool: ImportPool } | { ok: false; reason: string } {
  const trimmed: ImportPool = { stems: p.stems.map(s => s.trim()), right: p.right.map(s => s.trim()), wrong: p.wrong.map(s => s.trim()) };
  if (p.groups) {
    const wrong = new Set(trimmed.wrong);
    trimmed.groups = p.groups.map(g => g.map(s => s.trim()));
    if (trimmed.groups.some(g => g.some(t => !wrong.has(t)))) return { ok: false, reason: "กองช้อยส์: groups ต้องมีแต่ข้อความที่อยู่ใน wrong" };
  }
  const bad = [...trimmed.stems, ...trimmed.right, ...trimmed.wrong].find(t => invalidPoolText(t));
  if (bad !== undefined) return { ok: false, reason: `กองช้อยส์: ข้อความไม่ผ่าน "${bad.slice(0, 40)}"` };
  const issues = lintPool(trimmed);
  return issues.length ? { ok: false, reason: `กองช้อยส์: ${issues.join(" · ")}` } : { ok: true, pool: trimmed };
}

export function parseImportFile(raw: string): { ok: true; data: z.infer<typeof fileSchema> } | { ok: false; error: string } {
  if (new TextEncoder().encode(raw).length > MAX_IMPORT_BYTES) return { ok: false, error: "ไฟล์ใหญ่เกิน 5 MB" };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "ไฟล์ไม่ใช่ JSON ที่ถูกต้อง" };
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: `รูปแบบไฟล์ไม่ถูก: ${issueText(parsed.error)}` };
  if (!parsed.data.updates?.length && !parsed.data.create?.length) return { ok: false, error: "ไฟล์ไม่มี updates หรือ create" };
  return { ok: true, data: parsed.data };
}

export function planFileImport(bank: ExamQuestion[], raw: string, by: string, at: string) {
  const file = parseImportFile(raw);
  if (!file.ok) return { error: file.error };
  const { importVersion: version, note = "", updates = [], create = [] } = file.data;
  const current = new Map(bank.map(q => [q.id, q]));
  const seen = new Set<string>();
  const writes: ExamQuestion[] = [];
  const unknown: string[] = [];
  const invalid: FileImportSummary["invalid"] = [];
  let already = 0, updated = 0, created = 0, pools = 0;
  let seq = Math.max(0, ...bank.map(q => q.seq || 0));
  const done = (q: ExamQuestion) => q.importVersions?.includes(version);
  const stamp = (q: ExamQuestion) => ({ by, updatedAt: at, importVersions: [...(q.importVersions ?? []), version].slice(-20) });
  const source = "import-" + version;

  updates.forEach((item, i) => {
    const parsed = updateSchema.safeParse(item);
    const ref = typeof (item as { id?: unknown })?.id === "string" ? (item as { id: string }).id : `updates[${i}]`;
    if (!parsed.success) return void invalid.push({ ref, reason: issueText(parsed.error) });
    const u = parsed.data;
    if (seen.has(u.id)) return void invalid.push({ ref, reason: "รหัสซ้ำในไฟล์" });
    seen.add(u.id);
    const cur = current.get(u.id);
    if (!cur) return void unknown.push(u.id);
    if (done(cur)) return void already++;

    const touches = u.text !== undefined || u.choices !== undefined || u.answer !== undefined;
    if (cur.type === "essay" && (u.choices !== undefined || u.answer !== undefined)) return void invalid.push({ ref, reason: "ข้ออธิบายไม่มีช้อยส์" });
    const res = sanitizeBody({ ...bodyOf(cur), ...(u.text !== undefined ? { text: u.text } : {}), ...(u.choices ? { choices: u.choices } : {}),
      ...(u.answer !== undefined ? { answer: u.answer } : {}), game: u.game ?? cur.game });
    if (!res.ok) return void invalid.push({ ref, reason: res.error });
    const body: QuestionBody = res.body;
    if (touches && body.type !== "essay") {
      const issues = lintQuestion(body);
      if (issues.length) return void invalid.push({ ref, reason: issues.join(" · ") });
    }
    const changed = !sameContent(cur, body);
    let next: ExamQuestion = { ...cur, game: undefined, ...body, ...stamp(cur),
      ...(changed ? { prev: bodyOf(cur), pool: undefined, variants: [], note: "" } : {}) };

    if (u.pool || u.poolStatus) {
      if (cur.type !== "mc") return void invalid.push({ ref, reason: "กองช้อยส์ใช้ได้เฉพาะข้อปรนัย" });
      let items: ImportPool | undefined = next.pool;
      if (u.pool) {
        const checked = checkPool(u.pool);
        if (!checked.ok) return void invalid.push({ ref, reason: checked.reason });
        items = checked.pool;
      }
      if (!items) return void invalid.push({ ref, reason: "ยังไม่มีกองช้อยส์ให้เปลี่ยนสถานะ" });
      const status = u.poolStatus ?? "review";
      if (status === "active" && !usablePool(items)) return void invalid.push({ ref, reason: "กองช้อยส์ไม่ถึงขั้นต่ำ (โจทย์ 3 · ถูก 3 · ผิด 10) เปิดใช้ไม่ได้" });
      next = { ...next, pool: { ...(next.pool ?? {}), stems: items.stems, right: items.right, wrong: items.wrong, groups: items.groups, status,
        generatedAt: u.pool ? at : next.pool?.generatedAt ?? at, generatedBy: u.pool ? source : next.pool?.generatedBy ?? source,
        ...(u.pool ? { removed: undefined, checkNote: undefined } : {}) } };
      pools++;
    }
    writes.push(next);
    updated++;
  });

  create.forEach((item, i) => {
    const parsed = createSchema.safeParse(item);
    const ref = typeof (item as { newId?: unknown })?.newId === "string" ? (item as { newId: string }).newId : `create[${i}]`;
    if (!parsed.success) return void invalid.push({ ref, reason: issueText(parsed.error) });
    const c = parsed.data;
    if (seen.has(c.newId)) return void invalid.push({ ref, reason: "รหัสซ้ำในไฟล์" });
    seen.add(c.newId);
    const existing = current.get(c.newId);
    if (existing) return void (done(existing) ? already++ : invalid.push({ ref, reason: "มีรหัสนี้ในคลังแล้ว" }));
    const rubricText = Array.isArray(c.rubric) ? c.rubric.map(r => r.trim()).filter(Boolean).join("\n") : c.rubric?.trim();
    const explain = c.type === "mc" ? c.explain ?? "" : rubricText || c.explain || "";
    const res = sanitizeBody({ cat: c.cat, type: c.type, topic: c.topic ?? "", text: c.text, choices: c.choices ?? [],
      answer: c.answer ?? -1, essayPrompt: c.essayPrompt, explain, game: c.game });
    if (!res.ok) return void invalid.push({ ref, reason: res.error });
    if (c.type === "essay" && (c.choices?.length || c.pool)) return void invalid.push({ ref, reason: "ข้ออธิบายไม่มีช้อยส์" });
    const issues = lintQuestion(res.body);
    if (issues.length) return void invalid.push({ ref, reason: issues.join(" · ") });
    let q: ExamQuestion = { ...res.body, id: c.newId, seq: ++seq, status: c.status === "active" ? "use" : "review",
      note: "", by, updatedAt: at, importVersions: [version] };
    if (c.pool) {
      if (c.type !== "mc") return void invalid.push({ ref, reason: "กองช้อยส์ใช้ได้เฉพาะข้อปรนัย" });
      const checked = checkPool(c.pool);
      if (!checked.ok) return void invalid.push({ ref, reason: checked.reason });
      q = { ...q, pool: { ...checked.pool, status: usablePool(checked.pool) && c.status === "active" ? "active" : "review", generatedAt: at, generatedBy: source } };
      pools++;
    }
    writes.push(q);
    created++;
  });

  return {
    writes,
    summary: { version, note, total: writes.length, updated, created, pools, already, unknown, invalid } satisfies FileImportSummary
  };
}
