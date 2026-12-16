"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, HelpCircle, Pencil, Plus, RotateCcw, Sparkles, Undo2, X } from "lucide-react";
import { lintQuestion, questionLabel, type QuestionType, AI_LABEL, bodyOf, EXAM_CATS, EXAM_GAMES, GAME_LABEL, parseGame, exportText, type AiKind, type ExamQuestion, type QuestionBody } from "../lib/exam-bank.ts";
import { ChoicePoolReview } from "./ChoicePoolReview.tsx";
import type { PoolAction } from "../lib/exam-bank.ts";
import { QuestionText } from "./QuestionText.tsx";
import { drawableVariant } from "../lib/exam-variant-check.ts";
import { AnswerGuide } from "./AnswerGuide.tsx";
import { guideIssues, needsGuide, rubricFor, type GuideBatchResult } from "../lib/exam-guide.ts";

type BankResult = { ok: true; question: ExamQuestion } | { ok: false; error: string };
type AiResult = { ok: true; body: QuestionBody } | { ok: false; error: string };
type ImportResult = { ok: true; added: number; questions: ExamQuestion[] } | { ok: false; error: string };
type GuideResult = ({ ok: true } & GuideBatchResult) | { ok: false; error: string };

type Props = {
  initial: ExamQuestion[];
  canSave: boolean;
  save: (id: string | null, payload: string) => Promise<BankResult>;
  setStatus: (id: string, status: "use" | "drop") => Promise<BankResult>;
  undo: (id: string) => Promise<BankResult>;
  importSeed: () => Promise<ImportResult>;
  poolAction: (id: string, version: string, action: PoolAction) => Promise<BankResult>;
  variants: (id: string, version: string, action: "generate" | "bulk" | number) => Promise<BankResult>;
  rewrite: (id: string, version: string) => Promise<BankResult>;
  ai: (kind: AiKind, base: string, hint: string) => Promise<AiResult>;
  guides: (skip: string[]) => Promise<GuideResult>;
};

type Draft = QuestionBody & { review?: boolean };
type Proposal = { kind: AiKind; hint: string; base: QuestionBody; loading?: boolean; error?: string; body?: QuestionBody };

const L = "กขคงจฉ";
const NEW = "__new";
const FILTER_KEY = "exam-bank-filter";
const draftKey = (id: string) => `exam-bank-draft-${id}`;
const blank = (cat: string, type: QuestionType): QuestionBody => ({ cat, type, topic: "", text: "", choices: type !== "essay" ? ["", "", "", ""] : [], answer: -1, explain: "" });

function readDraft(id: string): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey(id)) || "null") as Draft | null;
  } catch {
    return null;
  }
}
function writeDraft(id: string, body: Draft | null) {
  try {
    if (body) localStorage.setItem(draftKey(id), JSON.stringify(body));
    else localStorage.removeItem(draftKey(id));
  } catch {
    /* private mode */
  }
}

/** Editor/AI base: the body plus the current guide (bodyOf leaves the guide out on purpose). */
const withGuide = (x: ExamQuestion): QuestionBody => ({ ...bodyOf(x), ...(x.guide?.length ? { guide: [...x.guide] } : {}) });

export function ExamBank({ initial, canSave, save, setStatus, undo, importSeed, ai, rewrite, variants, poolAction, guides }: Props) {
  const [list, setList] = useState<ExamQuestion[]>(initial);
  const [cat, setCat] = useState("");
  const [type, setType] = useState("");
  const [game, setGame] = useState("");
  const [status, setStatusFilter] = useState("use");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(40);
  const [editing, setEditing] = useState<string | null>(null);
  const [newMode, setNewMode] = useState<null | "manual" | "ask">(null);
  const [props, setProps] = useState<Record<string, Proposal>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState("");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    try {
      const f = JSON.parse(localStorage.getItem(FILTER_KEY) || "{}") as Record<string, string>;
      if (f.cat != null) setCat(f.cat);
      if (f.type != null) setType(f.type);
      if (f.game != null) setGame(f.game);
      if (f.status != null) setStatusFilter(f.status);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify({ cat, type, status, game }));
    } catch {
      /* ignore */
    }
  }, [cat, type, status, game]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const matching = useMemo(() => {
    const needle = q.trim();
    return list.filter(
      (x) =>
        (!cat || x.cat === cat) &&
        (!type || x.type === type) &&
        (!game || (game === "none" ? !parseGame(x.game) : x.game === game)) &&
        (!status || status === "lint" || (x.status || "use") === status) &&
        (!needle || `${x.text} ${x.essayPrompt || ""} ${x.choices.join(" ")} ${x.topic}`.includes(needle))
    );
  }, [list, cat, type, status, game, q]);

  const flagged = list.filter(x => lintQuestion(x).length);
  const [poolFilter, setPoolFilter] = useState("");
  const filtered = (status === "lint" ? matching.filter(x => lintQuestion(x).length) : matching).filter(x =>
    !poolFilter || (x.type === "mc" && (poolFilter === "review" ? x.pool?.status === "review" : !x.pool))
  );
  const using = list.filter((x) => (x.status || "use") === "use");
  const rewritten = new Set(list.filter(x => x.status !== "drop").map(x => x.rewriteOf));
  const targets = using.filter(x => lintQuestion(x).length && !rewritten.has(x.id));
  const missing = using.filter(x => !x.variants?.length && !lintQuestion(x).length);
  const [progress, setProgress] = useState("");
  const [bulk, setBulk] = useState(false);

  async function rewriteAll() {
    if (!confirm(`สร้างร่างรอตรวจจากข้อที่ใช้ทุกหมวด ${targets.length} ข้อ ข้ามข้อที่มีร่างแล้ว ต้นฉบับยังอยู่ มีค่าใช้ AI เปิดหน้านี้ไว้จนเสร็จ`)) return;
    setBulk(true);
    let count = 0;
    let error = "";
    for (const [i, x] of targets.entries()) {
      setProgress(`กำลังเขียนใหม่ ${i + 1}/${targets.length}`);
      const res = await rewrite(x.id, x.updatedAt).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้" }));
      if (res.ok) {
        upsert(res.question);
        count++;
      } else {
        error = res.error;
        if (error === "ยังไม่ได้ตั้งค่า AI" || error === "เชื่อมต่อไม่ได้") break;
      }
    }
    setProgress(`บันทึกรอตรวจ ${count} จาก ${targets.length} ข้อ${error ? " · " + error : ""}`);
    setBulk(false);
  }

  const missingPools = using.filter(x => x.type === "mc" && !x.pool);
  async function generateMissing(pools = false) {
    const queue = pools ? missingPools : missing;
    if (!confirm(`${pools ? "สร้างกองช้อยส์" : "สร้างแบบอื่น"}ให้ ${queue.length} ข้อ มีค่าใช้ AI เปิดหน้านี้ไว้จนเสร็จ`)) return;
    setBulk(true);
    let count = 0;
    for (const [i, x] of queue.entries()) {
      setProgress(`กำลังสร้าง ${i + 1}/${queue.length}`);
      const res = await (pools ? poolAction(x.id, x.updatedAt, "generate") : variants(x.id, x.updatedAt, "bulk")).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้" }));
      if (res.ok) {
        upsert(res.question);
        count++;
      } else if (res.error === "ไม่มีแบบที่ผ่านการตรวจ") continue;
      else {
        setProgress(`สร้างแล้ว ${count} ข้อ · ${res.error}`);
        setBulk(false);
        return;
      }
    }
    setProgress(`สร้างแล้ว ${count} จาก ${queue.length} ข้อ`);
    setBulk(false);
  }

  const missingGuides = list.filter(x => needsGuide(x));
  async function generateGuides() {
    if (!confirm(`สร้างหัวข้อแนะนำการตอบให้ข้อเขียน ${missingGuides.length} ข้อที่ยังไม่มี ทำทีละ 5 ข้อ บันทึกทันที มีค่าใช้ AI · ถ้าปิดหน้าไปก่อน กดอีกครั้งจะทำต่อจากที่ค้าง`)) return;
    setBulk(true);
    const skip: string[] = [];
    let count = 0;
    let left = missingGuides.length;
    for (;;) {
      setProgress(`กำลังสร้างหัวข้อแนะนำ เสร็จ ${count} · เหลือ ${left} ข้อ`);
      const res = await guides(skip).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ กดอีกครั้ง ระบบทำต่อจากที่ค้างไว้" }));
      if (!res.ok) {
        setProgress(`สร้างแล้ว ${count} ข้อ · ${res.error}`);
        break;
      }
      res.saved.forEach(upsert);
      count += res.saved.length;
      skip.push(...res.failed);
      left = res.remaining;
      if (!res.remaining || (!res.saved.length && !res.failed.length)) {
        setProgress(`สร้างหัวข้อแนะนำแล้ว ${count} ข้อ${skip.length ? ` · ไม่ผ่านการตรวจ ${skip.length} ข้อ (แก้เองในปุ่มแก้เอง หรือกดอีกครั้ง)` : ""}`);
        break;
      }
    }
    setBulk(false);
  }

  const upsert = (question: ExamQuestion) => setList((rows) => (rows.some((r) => r.id === question.id) ? rows.map((r) => (r.id === question.id ? question : r)) : [...rows, question]));
  const resetShown = () => setShown(40);

  async function run(id: string, fn: () => Promise<BankResult>, done: string) {
    setBusy((b) => ({ ...b, [id]: true }));
    const res = await fn().catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setBusy((b) => ({ ...b, [id]: false }));
    if (!res.ok) return setToast(res.error), false;
    upsert(res.question);
    setToast(done);
    return true;
  }

  async function saveEdit(id: string, body: Draft) {
    if (list.find(x => x.id === id)?.pool && !confirm("แก้ต้นฉบับแล้วกองช้อยส์เดิมจะถูกล้าง บันทึกต่อไหม?")) return;
    const ok = await run(id, () => save(id === NEW ? null : id, JSON.stringify(body)), body.review ? "บันทึกไว้ในรอตรวจแล้ว" : id === NEW ? "เพิ่มข้อแล้ว" : "บันทึกแล้ว");
    if (!ok) return;
    writeDraft(id, null);
    if (id === NEW) setNewMode(null);
    else setEditing(null);
  }

  async function askAi(id: string, kind: AiKind, base: QuestionBody, hint: string) {
    setProps((p) => ({ ...p, [id]: { kind, hint, base, loading: true } }));
    const res = await ai(kind, JSON.stringify(base), hint).catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setProps((p) => ({ ...p, [id]: res.ok ? { kind, hint, base, body: res.body } : { kind, hint, base, error: res.error } }));
  }
  const closeProp = (id: string) => setProps((p) => { const n = { ...p }; delete n[id]; return n; });

  async function acceptProp(id: string) {
    const p = props[id];
    if (!p?.body) return;
    const body = id === NEW ? { ...p.body, review: true, topic: p.hint.slice(0, 80) } : p.body;
    if (list.find(x => x.id === id)?.pool && !confirm("แก้ต้นฉบับแล้วกองช้อยส์เดิมจะถูกล้าง บันทึกต่อไหม?")) return;
    const ok = await run(id, () => save(id === NEW ? null : id, JSON.stringify(body)), id === NEW ? "บันทึกไว้ในรอตรวจแล้ว" : "บันทึกแล้ว · กดย้อนได้ถ้าเปลี่ยนใจ");
    if (ok) {
      closeProp(id);
      if (id === NEW) setNewMode(null);
    }
  }
  function propToEdit(id: string) {
    const p = props[id];
    if (!p?.body) return;
    writeDraft(id, { ...p.base, ...p.body, ...(id === NEW ? { review: true } : {}) });
    closeProp(id);
    if (id === NEW) setNewMode("manual");
    else setEditing(id);
  }

  async function doImport() {
    setBusy((b) => ({ ...b, import: true }));
    const res = await importSeed().catch(() => ({ ok: false as const, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" }));
    setBusy((b) => ({ ...b, import: false }));
    if (!res.ok) return setToast(res.error);
    setList(res.questions);
    setToast(`นำเข้า ${res.added} ข้อแล้ว`);
  }

  async function copyAll() {
    const rows = filtered.filter((x) => (x.status || "use") === "use");
    try {
      await navigator.clipboard.writeText(exportText(rows));
      setToast(`คัดลอก ${rows.length} ข้อแล้ว`);
    } catch {
      setToast("คัดลอกไม่ได้ในเบราว์เซอร์นี้");
    }
  }

  return (
    <div className="exam-bank__wrap">
      <div className="exam-bank__bar">
        <select aria-label="หมวด" value={cat} onChange={(e) => (setCat(e.target.value), resetShown())}>
          <option value="">ทุกหมวด</option>
          {EXAM_CATS.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="ประเภท" value={type} onChange={(e) => (setType(e.target.value), resetShown())}>
          <option value="">ทุกประเภท</option>
          <option value="mc">ปรนัย</option>
          <option value="essay">อธิบาย</option><option value="chain">เลือกแล้วอธิบาย</option>
        </select>
        <select aria-label="สถานะ" value={status} onChange={(e) => (setStatusFilter(e.target.value), resetShown())}>
          <option value="use">ข้อที่ใช้</option>
          <option value="lint">ต้องแก้เท่านั้น ({flagged.length})</option>
          <option value="review">รอตรวจ</option>
          <option value="drop">ข้อที่ไม่เอา</option>
          <option value="">ทั้งหมด</option>
        </select>
        <div className="exam-bank__search">
          <input type="search" placeholder="ค้นหาคำในข้อสอบ" value={q} onChange={(e) => (setQ(e.target.value), resetShown())} />
          <button type="button" className="staff-eval__btn" aria-label="วิธีใช้" onClick={() => setHelp((h) => !h)}><HelpCircle size={18} /></button>
        </div>
      </div>

      {help ? (
        <div className="staff-eval__card exam-bank__help">
          <b>วิธีใช้</b>
          <p className="staff-eval__muted"><b>แก้เอง</b> พิมพ์คำถาม ช้อยส์ กดวงกลมหน้าข้อที่ถูก แล้วบันทึก · ระหว่างพิมพ์เก็บร่างในเครื่องไว้ให้ ปิดหน้าไปก็ไม่หาย</p>
          <p className="staff-eval__muted"><b>อ่านง่ายขึ้น</b> AI เขียนให้สั้นและชัด ความหมายเดิม · <b>ปรับช้อยส์</b> AI ทำช้อยส์ผิดให้ดูเป็นไปได้ ไม่เดาง่าย · <b>ทำมาใหม่</b> AI ออกข้อใหม่แทนข้อนี้</p>
          <p className="staff-eval__muted">ข้อใหม่จาก AI อยู่ในรอตรวจจนกว่าจะกดใช้ข้อนี้ พิมพ์บอกเพิ่มแล้วกดลองอีกครั้งได้ · <b>ไม่เอา</b> ย้ายไปกองข้อที่ไม่เอา เอากลับมาได้ · <b>ย้อน</b> คืนฉบับก่อนแก้ครั้งล่าสุด</p>
          <p className="staff-eval__muted"><b>คัดลอกชุดข้อสอบ</b> คัดลอกข้อที่ใช้ตามตัวกรองตอนนี้ พร้อมเฉลย ไปวางใน Google Form หรือเอกสาร</p>
        </div>
      ) : null}

      <div className="exam-bank__stats">
        <span>ทั้งหมด {list.length}</span>
        <span>ใช้ {using.length}</span>
        <span>รอตรวจ {list.filter(x => x.status === "review").length}</span>
        <span>ไม่เอา {list.filter(x => x.status === "drop").length}</span>
        {EXAM_CATS.map((c) => <span key={c}>{c} {using.filter((x) => x.cat === c).length}</span>)}
      </div>

      {canSave && <div className="staff-eval__bar">
        <button className="staff-eval__btn exam-bank__ai" style={{ minHeight: 44 }} disabled={bulk || !targets.length} onClick={rewriteAll}>ให้ AI เขียนใหม่ทุกข้อที่ต้องแก้ ({targets.length})</button>
        <button className="staff-eval__btn" disabled={bulk || !missing.length} onClick={() => generateMissing()}>สร้างแบบอื่นทุกข้อที่ยังไม่มี ({missing.length})</button>
        <button className="staff-eval__btn" disabled={bulk || !missingPools.length} onClick={() => generateMissing(true)}>สร้างกองช้อยส์ทุกข้อที่ยังไม่มี ({missingPools.length})</button>
        <button className="staff-eval__btn exam-bank__ai" disabled={bulk || !missingGuides.length} onClick={generateGuides}>สร้างหัวข้อแนะนำการตอบ ({missingGuides.length})</button>
        <span role="status">{progress}</span>
      </div>}

      <div className="staff-eval__bar pool-filters" role="group" aria-label="กรองตามเกม">
        {[...EXAM_GAMES, "none" as const].map(value => <button key={value} className="staff-eval__btn"
          aria-pressed={game === value} onClick={() => { setGame(game === value ? "" : value); resetShown(); }}>
          {value === "none" ? "ยังไม่ระบุเกม" : GAME_LABEL[value]} ({list.filter(x => value === "none" ? !parseGame(x.game) : x.game === value).length})
        </button>)}
      </div>

      <div className="staff-eval__bar pool-filters">
        {(["review", "missing"] as const).map(value => <button key={value} className="staff-eval__btn"
          aria-pressed={poolFilter === value} onClick={() => { setPoolFilter(poolFilter === value ? "" : value); resetShown(); }}>
          {value === "review" ? "มีกองรออนุมัติ" : "ยังไม่มีกอง"}
        </button>)}
      </div>

      {!list.length ? (
        <div className="staff-eval__card">
          <b>คลังยังว่าง</b>
          <p className="staff-eval__muted">นำเข้าข้อสอบชุดแรก 257 ข้อ: ไฟล์ข้อสอบ 200 ข้อ + การใช้ระบบของร้าน 32 + กติกาเกมพื้นฐาน 25 · กดครั้งเดียวพอ</p>
          <div className="staff-eval__bar">
            <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={!canSave || busy.import} onClick={doImport}>
              {busy.import ? "กำลังนำเข้า..." : "นำเข้าข้อสอบชุดแรก"}
            </button>
          </div>
        </div>
      ) : null}

      {canSave ? (
        <div className="staff-eval__bar">
          <button type="button" className="staff-eval__btn staff-eval__btn--primary" onClick={() => { setNewMode("manual"); closeProp(NEW); }}><Plus size={17} /> เพิ่มข้อเอง</button>
          <button type="button" className="staff-eval__btn exam-bank__ai" onClick={() => { setNewMode("ask"); closeProp(NEW); }}><Sparkles size={17} /> ให้ AI ออกข้อใหม่</button>
          <button type="button" className="staff-eval__btn" onClick={copyAll}><Copy size={17} /> คัดลอกชุดข้อสอบ</button>
        </div>
      ) : (
        <p className="staff-eval__muted">กำลังดูในมุมคนอื่น แก้ไม่ได้</p>
      )}

      {newMode === "manual" ? (
        <div className="staff-eval__card">
          <b>เพิ่มข้อเอง</b>
          <Editor id={NEW} initial={readDraft(NEW) || blank(cat || EXAM_CATS[0], type === "chain" || type === "essay" ? type : "mc")} busy={!!busy[NEW]} onSave={(b) => saveEdit(NEW, b)} onCancel={() => { writeDraft(NEW, null); setNewMode(null); }} />
        </div>
      ) : null}
      {newMode === "ask" && !props[NEW] ? (
        <AskNew defaultCat={cat || EXAM_CATS[0]} onAsk={(base, hint) => askAi(NEW, "add", base, hint)} onCancel={() => setNewMode(null)} />
      ) : null}
      {newMode === "ask" && props[NEW] ? (
        <div className="staff-eval__card">
          <ProposalBox p={props[NEW]} busy={!!busy[NEW]} onAccept={() => acceptProp(NEW)} onRetry={(h) => askAi(NEW, "add", props[NEW].base, h)} onEdit={() => propToEdit(NEW)} onClose={() => { closeProp(NEW); setNewMode(null); }} acceptLabel="บันทึกรอตรวจ" />
        </div>
      ) : null}

      {filtered.length ? (
        filtered.slice(0, shown).map((x, i) => {
          const st = x.status || "use";
          if (editing === x.id) {
            return (
              <div key={x.id} className="staff-eval__card">
                <Editor id={x.id} initial={readDraft(x.id) || withGuide(x)} busy={!!busy[x.id]} onSave={(b) => saveEdit(x.id, b)} onCancel={() => { writeDraft(x.id, null); setEditing(null); }} />
              </div>
            );
          }
          const p = props[x.id];
          return (
            <div key={x.id} className={`staff-eval__card exam-bank__q${st === "drop" ? " exam-bank__q--drop" : ""}`}>
              <QuestionView q={x} n={i + 1} />
              {x.type === "mc" && x.pool && <ChoicePoolReview
                pool={x.pool} draftKey={`pool:${x.id}:${x.updatedAt}`} canSave={canSave} busy={bulk || !!busy[x.id]}
                submit={action => run(x.id, () => poolAction(x.id, x.updatedAt, action), action === "active" ? "เปิดใช้แล้ว" : "บันทึกแล้ว · รออนุมัติ")}
              />}
              {x.suggestedRubric && <details className="exam-variants">
                <summary>เกณฑ์ที่เสนอให้ตรวจ (ยังไม่ใช้ให้คะแนน)</summary>
                <ul>{x.suggestedRubric.rubric.map((line, i) => <li key={i}>{line}</li>)}</ul>
              </details>}
              {!!x.variants?.length && <details className="exam-variants">
                <summary>คำถามแบบอื่น ({x.variants.length})</summary>
                {x.variants.map((v, index) => <section key={v.text}>
                  <small>{v.source} · {new Date(v.at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}{drawableVariant(v) ? "" : " · ยังไม่ตรวจว่าตรงกับคำถามจริง ไม่ถูกสุ่มเข้าข้อสอบ"}</small>
                  <QuestionView q={{ ...bodyOf(x), ...v, explain: "" }} />
                  {canSave && <button className="staff-eval__btn" disabled={bulk || busy[x.id]} onClick={() => {
                    if (confirm("ลบคำถามแบบนี้ออกจากคลัง?")) void run(x.id, () => variants(x.id, x.updatedAt, index), "ลบแบบนี้แล้ว");
                  }}>ลบแบบนี้</button>}
                </section>)}
              </details>}
              {canSave ? (
                <div className="staff-eval__bar">
                  {x.type === "mc" && !x.pool && <button className="staff-eval__btn exam-bank__ai" disabled={bulk || busy[x.id]}
                    onClick={() => run(x.id, () => poolAction(x.id, x.updatedAt, "generate"), "สร้างกองแล้ว · รออนุมัติ")}>สร้างกองช้อยส์</button>}
                  <button className="staff-eval__btn exam-bank__ai" disabled={bulk || busy[x.id]} onClick={() => run(x.id, () => variants(x.id, x.updatedAt, "generate"), "บันทึกแบบที่ผ่านการตรวจแล้ว")}>{busy[x.id] ? "กำลังบันทึก" : "สร้างคำถามแบบอื่น"}</button>
                  <button type="button" className="staff-eval__btn" onClick={() => setEditing(x.id)}><Pencil size={16} /> แก้เอง</button>
                  <button type="button" className="staff-eval__btn exam-bank__ai" disabled={p?.loading} onClick={() => askAi(x.id, "simple", withGuide(x), "")}>อ่านง่ายขึ้น</button>
                  {x.type !== "essay" ? <button type="button" className="staff-eval__btn exam-bank__ai" disabled={p?.loading} onClick={() => askAi(x.id, "choices", withGuide(x), "")}>ปรับช้อยส์</button> : null}
                  <button type="button" className="staff-eval__btn exam-bank__ai" disabled={p?.loading} onClick={() => askAi(x.id, "redo", withGuide(x), "")}><RotateCcw size={16} /> ทำมาใหม่</button>
                  {x.prev ? <button type="button" className="staff-eval__btn" disabled={busy[x.id]} onClick={() => (!x.pool || confirm("ย้อนแล้วกองช้อยส์เดิมจะถูกล้าง ย้อนต่อไหม?")) && run(x.id, () => undo(x.id), "ย้อนแล้ว")}><Undo2 size={16} /> ย้อน</button> : null}
                  {st === "review" && <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy[x.id]} onClick={() => run(x.id, () => setStatus(x.id, "use"), "นำข้อนี้ไปใช้แล้ว")}>ใช้ข้อนี้</button>}
                  {st === "drop" ? (
                    <button type="button" className="staff-eval__btn" disabled={busy[x.id]} onClick={() => run(x.id, () => setStatus(x.id, "use"), "เอากลับมาแล้ว")}>เอากลับมา</button>
                  ) : (
                    <button type="button" className="staff-eval__btn exam-bank__drop" disabled={busy[x.id]} onClick={() => run(x.id, () => setStatus(x.id, "drop"), "ย้ายไปข้อที่ไม่เอาแล้ว")}><X size={16} /> ไม่เอา</button>
                  )}
                </div>
              ) : null}
              {p ? <ProposalBox p={p} busy={!!busy[x.id]} onAccept={() => acceptProp(x.id)} onRetry={(h) => askAi(x.id, p.kind, p.base, h)} onEdit={() => propToEdit(x.id)} onClose={() => closeProp(x.id)} acceptLabel="ใช้อันนี้" /> : null}
            </div>
          );
        })
      ) : list.length ? (
        <p className="staff-eval__muted exam-bank__empty">ไม่มีข้อที่ตรงกับตัวกรอง</p>
      ) : null}
      {filtered.length > shown ? (
        <div className="staff-eval__bar exam-bank__more"><button type="button" className="staff-eval__btn" onClick={() => setShown((s) => s + 40)}>แสดงเพิ่ม ({filtered.length - shown})</button></div>
      ) : null}

      {toast ? <div className="exam-bank__toast" role="status">{toast}</div> : null}
    </div>
  );
}

function QuestionView({ q, n }: { q: QuestionBody & Partial<ExamQuestion>; n?: number }) {
  const issues = lintQuestion(q);
  return (
    <>
      <div className="exam-bank__meta">
        {n ? <span>ข้อ {n}</span> : null}
        <span className="exam-bank__pill">{q.cat}</span>
        {q.topic ? <span className="exam-bank__pill">{q.topic}</span> : null}
        <span className="exam-bank__pill">{questionLabel[q.type]}</span>
        {!!issues.length && <span className="exam-bank__pill exam-bank__pill--drop">ต้องแก้</span>}
        {q.rewriteOf && <span>เขียนใหม่จาก {q.rewriteOf}</span>}
        {q.status === "review" && <span className="exam-bank__pill">รอตรวจ</span>}
        {q.status === "drop" ? <span className="exam-bank__pill exam-bank__pill--drop">ไม่เอา</span> : null}
        {q.note ? <span className="exam-bank__pill exam-bank__pill--note">{q.note}</span> : null}
        {q.by && q.updatedAt ? <span>แก้ล่าสุด {q.by}</span> : null}
      </div>
      {!!issues.length && <p className="staff-eval__muted">{issues.join(" · ")}</p>}
      <QuestionText className="exam-bank__text" text={q.text} type={q.type} game={q.game} />
      {q.type !== "essay" ? (
        <ul className="exam-bank__choices">
          {q.choices.map((c, k) => <li key={k} className={k === q.answer ? "is-right" : ""}>{L[k]}. {c}</li>)}
        </ul>
      ) : null}
      {q.type === "chain" && <p className="exam-bank__text">{q.essayPrompt}</p>}
      {q.type !== "mc" && <AnswerGuide guide={q.guide} hint={false} />}
      {q.explain ? <p className="staff-eval__muted exam-bank__explain">{q.type === "mc" ? "เหตุผล" : "แนวคำตอบ"}: {q.explain}</p> : null}
    </>
  );
}

function ProposalBox({ p, busy, onAccept, onRetry, onEdit, onClose, acceptLabel }: { p: Proposal; busy: boolean; onAccept: () => void; onRetry: (hint: string) => void; onEdit: () => void; onClose: () => void; acceptLabel: string }) {
  const [hint, setHint] = useState(p.hint);
  return (
    <div className="exam-bank__prop">
      <b>{AI_LABEL[p.kind]}{p.body ? " · ร่างจาก AI ยังไม่บันทึก" : ""}</b>
      {p.loading ? <p className="staff-eval__muted">AI กำลังเขียน...</p> : null}
      {p.error ? <p className="staff-eval__muted">{p.error}</p> : null}
      {p.body ? <QuestionView q={{ ...p.body }} /> : null}
      {!p.loading ? (
        <>
          <label className="staff-eval__field">
            <span>บอก AI เพิ่ม แล้วกดลองอีกครั้ง (ไม่ใส่ก็ได้)</span>
            <input type="text" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="เช่น ใช้ตัวอย่าง Lorcana แทน" />
          </label>
          <div className="staff-eval__bar">
            {p.body ? <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy} onClick={onAccept}>{acceptLabel}</button> : null}
            <button type="button" className="staff-eval__btn exam-bank__ai" onClick={() => onRetry(hint)}>ลองอีกครั้ง</button>
            {p.body ? <button type="button" className="staff-eval__btn" onClick={onEdit}>เอาไปแก้ต่อเอง</button> : null}
            <button type="button" className="staff-eval__btn" onClick={onClose}>ยกเลิก</button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function AskNew({ defaultCat, onAsk, onCancel }: { defaultCat: string; onAsk: (base: QuestionBody, hint: string) => void; onCancel: () => void }) {
  const [cat, setCat] = useState(defaultCat);
  const [type, setType] = useState<QuestionType>("mc");
  const [game, setGame] = useState<QuestionBody["game"]>();
  const [hint, setHint] = useState("");
  return (
    <div className="staff-eval__card">
      <b>ให้ AI ออกข้อใหม่</b>
      <div className="staff-eval__who">
        <label className="staff-eval__field"><span>หมวด</span><select value={cat} onChange={(e) => setCat(e.target.value)}>{EXAM_CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="staff-eval__field"><span>ประเภท</span><select value={type} onChange={(e) => setType(e.target.value as QuestionType)}><option value="mc">ปรนัย</option><option value="essay">อธิบาย</option><option value="chain">เลือกแล้วอธิบาย</option></select></label>
        <GameSelect value={game} onChange={setGame} />
      </div>
      <label className="staff-eval__field"><span>อยากได้ข้อเรื่องอะไร (ไม่ใส่ก็ได้)</span><input type="text" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="เช่น Riftbound กฎพื้นฐานการเริ่มเกม" /></label>
      <div className="staff-eval__bar">
        <button type="button" className="staff-eval__btn exam-bank__ai" onClick={() => onAsk({ ...blank(cat, type), ...(game ? { game } : {}) }, hint)}><Sparkles size={17} /> ออกข้อ</button>
        <button type="button" className="staff-eval__btn" onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  );
}

function Editor({ id, initial, busy, onSave, onCancel }: { id: string; initial: Draft; busy: boolean; onSave: (b: Draft) => void; onCancel: () => void }) {
  const [b, setB] = useState<Draft>(() => ({ ...initial, choices: initial.type !== "essay" && !initial.choices.length ? ["", "", "", ""] : [...initial.choices] }));
  const update = (next: Draft) => {
    setB(next);
    writeDraft(id, next);
  };
  const setChoice = (k: number, v: string) => update({ ...b, choices: b.choices.map((c, i) => (i === k ? v : c)) });
  const removeChoice = (k: number) => update({ ...b, choices: b.choices.filter((_, i) => i !== k), answer: b.answer === k ? -1 : b.answer > k ? b.answer - 1 : b.answer });
  return (
    <div className="exam-bank__editor">
      <div className="staff-eval__who">
        <label className="staff-eval__field"><span>หมวด</span><select value={b.cat} onChange={(e) => update({ ...b, cat: e.target.value })}>{EXAM_CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="staff-eval__field"><span>ประเภท</span><select value={b.type} onChange={(e) => update({ ...b, type: e.target.value as QuestionType, choices: e.target.value !== "essay" && !b.choices.length ? ["", "", "", ""] : b.choices })}><option value="mc">ปรนัย</option><option value="essay">อธิบาย</option><option value="chain">เลือกแล้วอธิบาย</option></select></label>
        <GameSelect value={b.game} onChange={(g) => update({ ...b, game: g })} />
      </div>
      <label className="staff-eval__field"><span>หัวข้อย่อย (ไม่ใส่ก็ได้ เช่น Pokémon, ปิดยอด)</span><input type="text" value={b.topic} onChange={(e) => update({ ...b, topic: e.target.value })} /></label>
      <label className="staff-eval__field"><span>คำถาม</span><textarea rows={b.type === "essay" ? 6 : 3} value={b.text} onChange={(e) => update({ ...b, text: e.target.value })} /></label>
      {b.type !== "essay" ? (
        <div className="staff-eval__field">
          <span>ช้อยส์ (กดวงกลมหน้าข้อที่ถูก)</span>
          {b.choices.map((c, k) => (
            <div key={k} className="exam-bank__chrow">
              <label className="exam-bank__radio"><input type="radio" name={`ans-${id}`} checked={b.answer === k} onChange={() => update({ ...b, answer: k })} aria-label={`ข้อ ${L[k]} ถูก`} /></label>
              <input type="text" value={c} placeholder={`ช้อยส์ ${L[k] || ""}`} onChange={(e) => setChoice(k, e.target.value)} />
              <button type="button" className="staff-eval__btn" aria-label="ลบช้อยส์" onClick={() => removeChoice(k)}><X size={16} /></button>
            </div>
          ))}
          {b.choices.length < 6 ? <div><button type="button" className="staff-eval__btn" onClick={() => update({ ...b, choices: [...b.choices, ""] })}><Plus size={16} /> เพิ่มช้อยส์</button></div> : null}
        </div>
      ) : null}
      {b.type === "chain" && <label className="staff-eval__field"><span>คำถามเขียนต่อ (ตอบอย่างน้อย N อย่าง)</span><textarea rows={2} value={b.essayPrompt || ""} onChange={e => update({ ...b, essayPrompt: e.target.value })} /></label>}
      {b.type !== "mc" && <GuideField b={b} update={update} />}
      <label className="staff-eval__field"><span>{b.type === "chain" ? "เกณฑ์ให้คะแนนส่วนเขียน (8 คะแนน)" : b.type === "mc" ? "เหตุผลของข้อที่ถูก (ไม่ใส่ก็ได้)" : "แนวคำตอบ (ไม่ใส่ก็ได้)"}</span><textarea rows={b.type === "essay" ? 8 : 2} value={b.explain} onChange={(e) => update({ ...b, explain: e.target.value })} /></label>
      <div className="staff-eval__bar">
        <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy} onClick={() => onSave(b)}>{busy ? "กำลังบันทึก..." : b.review ? "บันทึกรอตรวจ" : "บันทึก"}</button>
        <button type="button" className="staff-eval__btn" onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  );
}

function GameSelect({ value, onChange }: { value?: QuestionBody["game"]; onChange: (g: QuestionBody["game"]) => void }) {
  return (
    <label className="staff-eval__field"><span>เกม</span>
      <select value={value || ""} onChange={(e) => onChange(parseGame(e.target.value))}>
        <option value="">ไม่ระบุ</option>
        {EXAM_GAMES.map((g) => <option key={g} value={g}>{GAME_LABEL[g]}</option>)}
      </select>
    </label>
  );
}

/** หัวข้อแนะนำการตอบ — one heading per line; warns (does not block) when a heading gives away the rubric. */
function GuideField({ b, update }: { b: Draft; update: (next: Draft) => void }) {
  const lines = (b.guide ?? []).map(h => h.trim()).filter(Boolean);
  const { rubric, total } = rubricFor(b);
  const issues = lines.length ? guideIssues(lines, rubric, total, `${b.text}\n${b.essayPrompt ?? ""}`) : [];
  return (
    <label className="staff-eval__field">
      <span>หัวข้อแนะนำการตอบ บรรทัดละหัวข้อ บอกว่าต้องเขียนเรื่องอะไร ไม่บอกคำตอบ เช่น จะดูแลลูกค้าคนนี้อย่างไร (3 คะแนน) · ลบทั้งหมด = ไม่แสดง</span>
      <textarea rows={3} value={(b.guide ?? []).join("\n")} onChange={e => update({ ...b, guide: e.target.value.split("\n") })} />
      {issues.length ? <p className="exam-bank__guide-warn">{issues.join(" · ")}</p> : null}
    </label>
  );
}
