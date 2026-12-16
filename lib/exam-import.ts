import { sanitizeGuide } from "./exam-guide.ts";
import { invalidPoolText, poolKey, usablePool, type ExamQuestion, type PoolItems } from "./exam-bank.ts";

/** `guide` (optional) = หัวข้อแนะนำการตอบ for this form when its scenario differs from the first one. */
type Form = { scene: string; ask: string; c: string[]; write: string; guide?: string[] };
export type ReviewedBank = {
  version: string;
  mc: (PoolItems & { id: string; checkNote: string })[];
  chains: { sourceId: string; cat: string; forms: Form[]; a: number; rubric: string[]; guide?: string[] }[];
  essays: { id: string; texts: string[]; rubric: string[]; guide?: string[] }[];
};

export function planImport(bank: ExamQuestion[], data: ReviewedBank, by: string, at: string) {
  const current = new Map(bank.map(q => [q.id, q]));
  const writes: ExamQuestion[] = [];
  const unknown: string[] = [];
  let already = 0, dropped = 0, active = 0, review = 0, chains = 0, essays = 0;
  let seq = Math.max(0, ...bank.map(q => q.seq || 0));
  const stamp = { by, updatedAt: at, importVersion: data.version };
  const source = "import-" + data.version;

  function existing(id: string, type: "mc" | "essay") {
    const q = current.get(id);
    if (!q || q.type !== type) unknown.push(id);
    else if (q.importVersion === data.version) already++;
    else return q;
  }

  for (const item of data.mc) {
    const q = existing(item.id, "mc");
    if (!q) continue;
    const seen = new Set<string>();
    function keep(text: string) {
      if (typeof text !== "string" || invalidPoolText(text) || seen.has(poolKey(text))) {
        dropped++;
        return false;
      }
      seen.add(poolKey(text));
      return true;
    }
    const pool = { stems: item.stems.filter(keep), right: item.right.filter(keep), wrong: item.wrong.filter(keep) };
    const ready = usablePool(pool);
    if (ready) active++;
    else review++;
    writes.push({ ...q, ...stamp, pool: { ...pool, status: ready ? "active" : "review",
      generatedBy: source, generatedAt: at, checkNote: item.checkNote } });
  }

  function body(form: Form) {
    const guide = sanitizeGuide(form.guide);
    return { text: [form.scene, form.ask].join("\n"), choices: form.c, essayPrompt: form.write, ...(guide.length ? { guide } : {}) };
  }
  for (const item of data.chains) {
    const id = item.sourceId + "-chain";
    if (current.has(id)) {
      already++;
      continue;
    }
    const [first, ...others] = item.forms;
    const guide = sanitizeGuide(item.guide);
    writes.push({ ...stamp, id, seq: ++seq, cat: item.cat, type: "chain", status: "review",
      topic: current.get(item.sourceId)?.topic || "", note: "", ...body(first), ...(guide.length ? { guide } : {}),
      answer: item.a, explain: item.rubric.join("\n"),
      variants: others.map(form => ({ ...body(form), source, at })) });
    chains++;
  }

  for (const item of data.essays) {
    const q = existing(item.id, "essay");
    if (!q) continue;
    const variants = [...(q.variants ?? [])];
    for (const text of new Set(item.texts)) {
      if (text !== q.text && !variants.some(v => v.text === text)) variants.push({ text, choices: [], source, at });
    }
    const guide = sanitizeGuide(item.guide);
    writes.push({ ...q, ...stamp, variants, suggestedRubric: { status: "review", rubric: item.rubric },
      ...(guide.length && !q.guide?.length ? { guide } : {}) });
    essays++;
  }
  return { writes, summary: { total: writes.length, unknown, already, dropped, active, review, chains, essays } };
}

export type ImportSummary = ReturnType<typeof planImport>["summary"];
export type ImportResult = { error: string } | { summary: ImportSummary; token: string | null };
