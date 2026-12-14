"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RotateCcw, Shuffle, Trash2, X } from "lucide-react";
import { questionLabel, type QuestionType, EXAM_CATS, type ExamQuestion } from "../lib/exam-bank.ts";
import { DEFAULT_DURATION_MIN, pickQuestions, swapCandidate, type PickPlan } from "../lib/exam-run.ts";

type CreateResult = { ok: true; id: string } | { ok: false; error: string };

type Props = {
  bank: ExamQuestion[];
  staff: { code: string; name: string }[];
  canSave: boolean;
  create: (payload: string) => Promise<CreateResult>;
};

type Draft = {
  title: string;
  durationMin: number;
  openFrom: string;
  openUntil: string;
  assignAll: boolean;
  assignees: string[];
  plan: PickPlan;
  ids: string[];
};

const DRAFT_KEY = "exam-set-draft";

/** datetime-local value in the browser's own time zone */
function localInput(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function blankDraft(): Draft {
  const now = Date.now();
  return {
    title: "",
    durationMin: DEFAULT_DURATION_MIN,
    openFrom: localInput(now),
    openUntil: localInput(now + 7 * 24 * 3600_000),
    assignAll: true,
    assignees: [],
    plan: EXAM_CATS.map((cat) => ({ cat, mc: 0, essay: 0, chain: 0 })),
    ids: []
  };
}

export function ExamSetBuilder({ bank, staff, canSave, create }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [loaded, setLoaded] = useState(false);
  const [short, setShort] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as Draft | null;
      if (saved && Array.isArray(saved.ids)) {
        const base = blankDraft();
        // ข้อที่ถูกลบหรือย้ายไป "ไม่เอา" หลังเก็บร่าง → เอาออกจากร่าง แล้วบอกแอดมิน
        const ok = new Set(bank.filter((x) => (x.status || "use") === "use").map((x) => x.id));
        const ids = saved.ids.filter((id) => ok.has(id));
        if (ids.length < saved.ids.length) setMsg(`เอาออกจากร่าง ${saved.ids.length - ids.length} ข้อ เพราะถูกลบหรือย้ายไปไม่เอาในคลังแล้ว`);
        setDraft({ ...base, ...saved, ids, plan: base.plan.map((row) => saved.plan?.find((r) => r.cat === row.cat) || row) });
        if (saved.ids.length || saved.title) setOpen(true);
      }
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* private mode */
    }
  }, [draft, loaded]);

  const usable = useMemo(() => bank.filter((x) => (x.status || "use") === "use"), [bank]);
  const byId = useMemo(() => new Map(bank.map((x) => [x.id, x])), [bank]);
  const avail = (cat: string, type: QuestionType) => usable.filter((x) => x.cat === cat && x.type === type).length;
  const chosen = draft.ids.map((id) => byId.get(id)).filter(Boolean) as ExamQuestion[];
  const mcCount = chosen.filter((x) => x.type === "mc").length;
  const essayCount = chosen.length - mcCount;

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const setPlan = (cat: string, type: QuestionType, v: string) =>
    setDraft((d) => ({ ...d, plan: d.plan.map((r) => (r.cat === cat ? { ...r, [type]: Math.max(0, Math.min(200, Math.floor(Number(v) || 0))) } : r)) }));

  function roll() {
    const res = pickQuestions(bank, draft.plan, String(Date.now()));
    patch({ ids: res.picked.map((x) => x.id) });
    setShort(res.short);
    setMsg(res.picked.length ? `สุ่มได้ ${res.picked.length} ข้อ` : "ยังไม่ได้ใส่จำนวนข้อ");
  }
  function swap(id: string) {
    const cur = byId.get(id);
    if (!cur) return;
    const next = swapCandidate(bank, draft.ids, cur, `${id}:${Date.now()}`);
    if (!next) return setMsg("หมวดนี้ไม่มีข้ออื่นให้สลับแล้ว");
    patch({ ids: draft.ids.map((x) => (x === id ? next.id : x)) });
  }
  const remove = (id: string) => patch({ ids: draft.ids.filter((x) => x !== id) });
  const add = (id: string) => !draft.ids.includes(id) && patch({ ids: [...draft.ids, id] });

  const matches = useMemo(() => {
    const needle = q.trim();
    if (!needle) return [];
    const taken = new Set(draft.ids);
    return usable.filter((x) => !taken.has(x.id) && `${x.text} ${x.topic} ${x.choices.join(" ")}`.includes(needle)).slice(0, 8);
  }, [q, usable, draft.ids]);

  async function doSave() {
    setMsg("");
    const from = Date.parse(draft.openFrom);
    const until = Date.parse(draft.openUntil);
    if (!Number.isFinite(from) || !Number.isFinite(until)) return setMsg("ใส่วันเวลาเริ่มและปิดให้ครบ");
    if (until <= from) return setMsg("เวลาปิดต้องหลังเวลาเริ่ม");
    setBusy(true);
    let res: CreateResult;
    try {
      const payload = {
        title: draft.title,
        durationMin: draft.durationMin,
        openFrom: new Date(from).toISOString(),
        openUntil: new Date(until).toISOString(),
        assignAll: draft.assignAll,
        assignees: draft.assignees,
        questionIds: draft.ids
      };
      res = await create(JSON.stringify(payload));
    } catch {
      res = { ok: false, error: "เชื่อมต่อไม่ได้ ลองอีกครั้ง" };
    }
    setBusy(false);
    if (!res.ok) return setMsg(res.error);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    setDraft(blankDraft());
    setShort([]);
    setOpen(false);
    setMsg("สร้างชุดข้อสอบแล้ว พนักงานเห็นที่หน้าข้อสอบออนไลน์");
    router.refresh();
  }

  if (!canSave) return <p className="staff-eval__muted">กำลังดูในมุมคนอื่น สร้างชุดข้อสอบไม่ได้</p>;

  if (!open) {
    return (
      <div className="staff-eval__bar">
        <button type="button" className="staff-eval__btn staff-eval__btn--primary" onClick={() => setOpen(true)}><Plus size={17} aria-hidden /> สร้างชุดข้อสอบใหม่</button>
        {msg ? <p className="staff-eval__muted" role="status">{msg}</p> : null}
      </div>
    );
  }

  return (
    <div className="staff-eval__card exam-sets__builder">
      <div className="exam-sets__head">
        <b>สร้างชุดข้อสอบ</b>
        <button type="button" className="staff-eval__btn" aria-label="ปิด" onClick={() => setOpen(false)}><X size={17} aria-hidden /></button>
      </div>
      <p className="staff-eval__muted">ร่างเก็บในเครื่องอัตโนมัติ ปิดหน้าไปก็ไม่หาย</p>

      <label className="staff-eval__field">
        <span>ชื่อชุด</span>
        <input type="text" value={draft.title} maxLength={120} placeholder="เช่น สอบพนักงานรอบ ธ.ค. 69" onChange={(e) => patch({ title: e.target.value })} />
      </label>
      <div className="exam-sets__grid3">
        <label className="staff-eval__field">
          <span>เวลาทำ (นาที)</span>
          <input type="number" inputMode="numeric" min={5} max={300} value={draft.durationMin} onChange={(e) => patch({ durationMin: Number(e.target.value) || 0 })} />
        </label>
        <label className="staff-eval__field">
          <span>เริ่มทำได้ตั้งแต่</span>
          <input type="datetime-local" value={draft.openFrom} onChange={(e) => patch({ openFrom: e.target.value })} />
        </label>
        <label className="staff-eval__field">
          <span>เริ่มทำได้ถึง</span>
          <input type="datetime-local" value={draft.openUntil} onChange={(e) => patch({ openUntil: e.target.value })} />
        </label>
      </div>
      <p className="staff-eval__muted">คนที่กดเริ่มก่อนเวลาปิด ทำต่อได้จนครบเวลาของตัวเอง</p>

      <div className="staff-eval__field">
        <span>คนสอบ</span>
        <div className="staff-eval__seg">
          <button type="button" aria-pressed={draft.assignAll} onClick={() => patch({ assignAll: true })}>ทุกคน</button>
          <button type="button" aria-pressed={!draft.assignAll} onClick={() => patch({ assignAll: false })}>เลือกเอง</button>
        </div>
        {!draft.assignAll ? (
          <div className="staff-eval__ticks">
            {staff.map((p) => {
              const on = draft.assignees.includes(p.code);
              return (
                <label key={p.code} className={on ? "is-on" : undefined}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => patch({ assignees: on ? draft.assignees.filter((c) => c !== p.code) : [...draft.assignees, p.code] })}
                  />
                  <span className="exam-sets__name">{p.name}</span>
                </label>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="staff-eval__field">
        <span>จำนวนข้อต่อหมวด (สุ่มจากข้อที่ใช้)</span>
        <div className="exam-sets__plan">
          <span className="exam-sets__plan-h">หมวด</span>
          <span className="exam-sets__plan-h">ปรนัย</span>
          <span className="exam-sets__plan-h">อธิบาย</span>
          <span className="exam-sets__plan-h">เลือกแล้วอธิบาย</span>
          {draft.plan.map((row) => (
            <PlanRow key={row.cat} row={row} availMc={avail(row.cat, "mc")} availEssay={avail(row.cat, "essay")} availChain={avail(row.cat, "chain")} onChange={setPlan} />
          ))}
        </div>
      </div>
      <div className="staff-eval__bar">
        <button type="button" className="staff-eval__btn staff-eval__btn--primary" onClick={roll}><Shuffle size={17} aria-hidden /> สุ่มข้อ</button>
        <button type="button" className="staff-eval__btn" onClick={() => { setDraft(blankDraft()); setShort([]); setMsg("ล้างร่างแล้ว"); }}><Trash2 size={17} aria-hidden /> ล้างร่าง</button>
      </div>
      {short.length ? <p className="exam-take__error">ข้อไม่พอ: {short.join(" · ")}</p> : null}

      {chosen.length ? (
        <>
          <div className="exam-bank__stats">
            <span>รวม {chosen.length} ข้อ</span>
            <span>ปรนัย {mcCount}</span>
            <span>อธิบายรวมแบบเลือกก่อน {essayCount}</span>
            <span>คะแนนเต็ม {mcCount + essayCount * 10}</span>
          </div>
          <ol className="exam-sets__preview">
            {chosen.map((x, i) => (
              <li key={x.id}>
                <span className="exam-take__rn">{i + 1}</span>
                <span className="exam-sets__ptext">
                  <small className="exam-bank__meta">{x.cat} · {questionLabel[x.type]}</small>
                  <span>{x.text}</span>
                </span>
                <span className="exam-sets__pbtn">
                  <button type="button" className="staff-eval__btn" aria-label="สลับเป็นข้ออื่น" title="สลับเป็นข้ออื่น" onClick={() => swap(x.id)}><RotateCcw size={16} aria-hidden /></button>
                  <button type="button" className="staff-eval__btn exam-bank__drop" aria-label="เอาออก" title="เอาออก" onClick={() => remove(x.id)}><X size={16} aria-hidden /></button>
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      <div className="staff-eval__field">
        <span>เพิ่มข้อเฉพาะ (ค้นจากคลัง)</span>
        <div className="exam-bank__search">
          <input type="search" placeholder="พิมพ์คำในข้อสอบ" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {matches.map((x) => (
          <button key={x.id} type="button" className="exam-sets__match" onClick={() => add(x.id)}>
            <Plus size={16} aria-hidden />
            <span><small className="exam-bank__meta">{x.cat} · {questionLabel[x.type]}</small>{x.text}</span>
          </button>
        ))}
        {q.trim() && !matches.length ? <p className="staff-eval__muted">ไม่เจอข้อที่ตรง</p> : null}
      </div>

      {msg ? <p className="staff-eval__muted" role="status">{msg}</p> : null}
      <div className="staff-eval__bar">
        <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy || !chosen.length} onClick={() => void doSave()}>
          {busy ? "กำลังบันทึก…" : `บันทึกชุดข้อสอบ (${chosen.length} ข้อ)`}
        </button>
      </div>
    </div>
  );
}

function PlanRow({
  row,
  availMc,
  availEssay,
  availChain,
  onChange
}: {
  row: PickPlan[number];
  availMc: number;
  availEssay: number;
  availChain: number;
  onChange: (cat: string, type: QuestionType, v: string) => void;
}) {
  return (
    <>
      <span className="exam-sets__plan-cat">{row.cat}</span>
      <label className="exam-sets__plan-in">
        <input type="number" inputMode="numeric" min={0} max={availMc} value={row.mc || ""} placeholder="0" aria-label={`${row.cat} ปรนัย`} onChange={(e) => onChange(row.cat, "mc", e.target.value)} />
        <small>มี {availMc}</small>
      </label>
      <label className="exam-sets__plan-in">
        <input type="number" inputMode="numeric" min={0} max={availEssay} value={row.essay || ""} placeholder="0" aria-label={`${row.cat} อธิบาย`} onChange={(e) => onChange(row.cat, "essay", e.target.value)} />
        <small>มี {availEssay}</small>
      </label>
      <label className="exam-sets__plan-in">
        <input type="number" inputMode="numeric" min={0} max={availChain} value={row.chain || ""} placeholder="0" aria-label={`${row.cat} เลือกแล้วอธิบาย`} onChange={(e) => onChange(row.cat, "chain", e.target.value)} />
        <small>มี {availChain}</small>
      </label>
    </>
  );
}
