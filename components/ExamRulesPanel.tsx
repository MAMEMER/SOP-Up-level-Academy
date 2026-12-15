"use client";

import { useEffect, useState } from "react";
import { EXAM_CATS } from "../lib/exam-bank.ts";
import { monthlyDefaults, type ExamPassRules } from "../lib/exam-run.ts";

type Props = {
  initial: ExamPassRules;
  save: (rules: ExamPassRules) => Promise<string>;
};

const draftKey = "exam-pass-rules-draft";
function fields(rules: ExamPassRules) {
  return {
    months: (rules.monthly ?? monthlyDefaults).map(row => ({ from: row.from, value: String(row.overall) })),
    rows: EXAM_CATS.map(cat => ({ cat, min: String(rules.categories[cat].minPercent), critical: rules.categories[cat].critical }))
  };
}

export function ExamRulesPanel({ initial, save }: Props) {
  const [saved, setSaved] = useState(fields(initial));
  const [draft, setDraft] = useState(saved);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      const local = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (local?.base === JSON.stringify(fields(initial))) {
        setDraft(local.draft);
        setMessage("เปิดร่างที่ยังไม่ได้บันทึก");
      }
    } catch { /* private mode */ }
  }, [initial]);

  function update(next: typeof draft, reset = false) {
    setDraft(next);
    setMessage("");
    try {
      if (reset) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify({ base: JSON.stringify(saved), draft: next }));
    } catch { /* private mode */ }
  }

  async function submit() {
    setBusy(true);
    const error = await save({
      minPercent: initial.minPercent,
      monthly: draft.months.map(m => ({ from: m.from, overall: Number(m.value) })),
      categories: Object.fromEntries(draft.rows.map(r => [r.cat, { minPercent: Number(r.min), critical: r.critical }]))
    }).catch(() => "เชื่อมต่อไม่ได้ ลองอีกครั้ง");
    setBusy(false);
    if (!error) {
      setSaved(draft);
      update(draft, true);
    }
    setMessage(error || "บันทึกเกณฑ์แล้ว");
  }

  const number = { type: "number", min: 0, max: 100, step: "any", required: true };
  return (
    <details className="exam-sets__rules">
      <summary>เกณฑ์ผ่าน · ค่าเริ่มต้น แก้ได้</summary>
      <p className="staff-eval__muted">คะแนนรวมใช้ตามเดือนที่ส่ง เกณฑ์รายหมวดมีผลทุกรอบ รวมถึงผลเดิม</p>
      <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <fieldset disabled={busy}>
          {draft.months.map(m => <label key={m.from}>คะแนนรวมตั้งแต่ {m.from} (%)
            <input {...number} value={m.value} onChange={e => update({ ...draft, months: draft.months.map(x => x === m ? { ...x, value: e.target.value } : x) })} />
          </label>)}
          {draft.rows.map(row => {
            const edit = (patch: Partial<typeof row>) => update({ ...draft, rows: draft.rows.map(r => r === row ? { ...r, ...patch } : r) });
            return (
              <div key={row.cat}>
                <label>{row.cat} (%) <input {...number} value={row.min} onChange={e => edit({ min: e.target.value })} /></label>
                <label><input type="checkbox" aria-label={`บังคับผ่าน ${row.cat}`} checked={row.critical} onChange={e => edit({ critical: e.target.checked })} /> บังคับ</label>
              </div>
            );
          })}
          <button className="staff-eval__btn staff-eval__btn--primary">{busy ? "กำลังบันทึก" : "บันทึกเกณฑ์"}</button>{" "}
          <button className="staff-eval__btn" type="button" onClick={() => update(saved, true)}>คืนค่าที่บันทึก</button>
        </fieldset>
        <span role="status">{message}</span>
      </form>
    </details>
  );
}
