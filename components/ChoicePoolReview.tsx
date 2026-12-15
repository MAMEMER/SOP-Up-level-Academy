"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, Shuffle, Trash2 } from "lucide-react";
import { lintPool, poolItems, poolKeys, poolTarget, usablePool, type ChoicePool, type PoolAction, type PoolItems } from "../lib/exam-bank.ts";
import { samplePool } from "../lib/exam-run.ts";

const labels = { stems: "โจทย์", right: "ช้อยส์ถูก", wrong: "ช้อยส์ผิด" };
const btn = "staff-eval__btn";
type Field = keyof PoolItems;
type Edit = { field: Field; index: number; text: string };

export function ChoicePoolReview({ pool, draftKey, canSave, busy, submit }: {
  pool: ChoicePool; draftKey: string; canSave: boolean; busy: boolean;
  submit: (action: PoolAction) => Promise<boolean>;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [open, setOpen] = useState(false);
  const [sample, setSample] = useState<ReturnType<typeof samplePool>>();
  const active = pool.status === "active";
  const ready = usablePool(pool);
  const removed = poolKeys.flatMap(k => (pool.removed?.[k] ?? []).map(t => labels[k] + " · " + t));
  useEffect(() => {
    setSample(undefined);
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (draft && poolKeys.includes(draft.field)) { setEdit(draft); setOpen(true); }
    } catch { /* storage unavailable */ }
  }, [draftKey]);

  function update(value: Edit | null) {
    setEdit(value);
    try {
      if (value) localStorage.setItem(draftKey, JSON.stringify(value));
      else localStorage.removeItem(draftKey);
    } catch { /* storage unavailable */ }
  }

  function renderRow(field: Field, index: number) {
    const text = pool[field][index];
    const label = labels[field] + " " + (index + 1);
    if (edit?.field === field && edit.index === index) {
      const next = poolItems(pool);
      next[field] = [...next[field]];
      next[field][index] = edit.text.trim();
      const error = lintPool(next)[0];
      return <div className="pool-edit" key={index}>
        <textarea autoFocus rows={3} aria-label={label} disabled={busy} value={edit.text}
          onChange={e => update({ ...edit, text: e.target.value })} />
        {edit.text && error && <div role="alert">{error}</div>}
        <div className="staff-eval__bar">
          <button className={btn} disabled={busy || !!error} onClick={async () => {
            if (await submit(next)) update(null);
          }}>บันทึก</button>
          <button className={btn} disabled={busy} onClick={() => update(null)}>ยกเลิก</button>
        </div>
      </div>;
    }
    const start = () => update({ field, index, text: text ?? "" });
    if (text === undefined) return canSave && index < 60 && <button key={index} className={btn} disabled={busy || !!edit} onClick={start}>
      <Plus size={16} />เพิ่ม{labels[field]}
    </button>;
    return <div className="pool-row" key={index}>
      <span>{text}</span>
      {canSave && <>
        <button disabled={busy || !!edit} aria-label={"แก้" + label} onClick={start}><Pencil size={17} /></button>
        <button disabled={busy || !!edit} aria-label={"ลบ" + label} onClick={() => {
          if (confirm("ลบรายการนี้ออกจากกอง?")) void submit({ ...poolItems(pool), [field]: pool[field].filter((_, i) => i !== index) });
        }}><Trash2 size={17} /></button>
      </>}
    </div>;
  }

  return <details className="exam-variants pool-review" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>กองช้อยส์ · {active ? "เปิดใช้" : "รออนุมัติ"} ({poolKeys.map(k => pool[k].length).join(" / ")})</summary>
    {open && <>
    <div className="staff-eval__bar">
      <button className={btn} disabled={!ready || !!edit} onClick={() => setSample(samplePool(pool, crypto.randomUUID()))}><Shuffle size={17} />ลองสุ่ม</button>
      {canSave && <button className={btn + (active ? "" : " staff-eval__btn--primary")} disabled={busy || !!edit || (!ready && !active)}
        onClick={() => submit(active ? "review" : "active")}>{active ? "ปิดใช้" : "อนุมัติใช้กองนี้"}</button>}
    </div>
    {!ready && <p>{lintPool(pool)[0] || "ขั้นต่ำ โจทย์ 3 · ช้อยส์ถูก 3 · ช้อยส์ผิด 10"}</p>}
    {active && <p>แก้หรือลบแล้วต้องอนุมัติใหม่</p>}
    {sample && <section aria-live="polite">
      <p className="exam-bank__text">{sample.text}</p>
      <ul className="exam-bank__choices">{sample.choices.map((text, i) =>
        <li key={text} className={i === sample.answer ? "is-right" : ""}>{"กขคง"[i]}. {text}{i === sample.answer && " (ถูก)"}</li>)}</ul>
    </section>}
    {pool.checkNote && <p>ผลตรวจจาก AI · {pool.checkNote}</p>}
    {!!removed.length && <details className="pool-removed"><summary>ตัดออก ({removed.length})</summary>
      {removed.map((t, i) => <div key={i}>{t}</div>)}</details>}
    <div className="pool-lists">{poolKeys.map(k => <section key={k}>
      <strong>{labels[k]} {pool[k].length}/{poolTarget[k]}</strong>
      {pool[k].map((_, i) => renderRow(k, i))}
      {renderRow(k, pool[k].length)}
    </section>)}</div>
    </>}
  </details>;
}
