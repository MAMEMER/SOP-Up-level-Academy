"use client";

import { ExamResultTable } from "./ExamResultTable.tsx";
import type { ExamResult } from "../lib/exam-run.ts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  developmentSteps,
  groupNames,
  groupResult,
  itemsFor,
  monthlyFixList,
  monthlyGrade,
  monthlyScore,
  observeItems,
  positions,
  skillTracks,
  asSkillTrack,
  diffTouched,
  LEVEL_ZERO_TEXT,
  mergeTouched,
  promotionReadiness,
  skills,
  systemItems,
  TARGET_LEVEL,
  type EvalAnswers,
  type EvalPosition,
  type SkillResult,
  type SkillScores,
  type SkillTrack
} from "../lib/staff-eval-criteria.ts";
import type { StaffEvalRecord } from "../lib/staff-eval-store.ts";
import { fillEmptySystem, type AutoSystemAnswers } from "../lib/staff-eval-auto.ts";
import { profileFromSessions, roundEndIso, type SkillSession } from "../lib/skill-sessions.ts";

type StaffOption = { code: string; name: string; position: EvalPosition };
type SaveResult = { ok: true; record: StaffEvalRecord } | { ok: false; error: string };
type SessionResult = { ok: true; session: SkillSession } | { ok: false; error: string };
/** การสอบที่กำลังกรอก (ยังไม่บันทึก) — เก็บร่างในเครื่องกันหาย */
type SessionDraft = { v?: 2; code: string; skillId: string; scores: (number | null)[]; note: string; at: string };
const sessionDraftKey = (code: string) => `skill-session-draft:${code}`;
/** เวลาตอนนี้ในรูปแบบ datetime-local ของเครื่อง */
function nowLocal() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function sessionTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(d);
}

type Sheet = {
  position: EvalPosition;
  /** ไม่มี = ชุดเต็ม (ร่างและผลเก่า) */
  skillTrack?: SkillTrack;
  answers: EvalAnswers;
  skills: SkillScores;
  notes: Record<string, string>;
};

type View = "monthly" | "skills" | "history" | "howto";
const VIEWS: { id: View; label: string }[] = [
  { id: "monthly", label: "ผลงานเดือนนี้" },
  { id: "skills", label: "สกิลติดตัว" },
  { id: "history", label: "ประวัติ" },
  { id: "howto", label: "วิธีใช้" }
];

function thisRound() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const emptyAnswers = (): EvalAnswers => ({ system: {}, observe: {}, gate: false });
const draftKey = (code: string, round: string) => `staff-eval-draft:${code}:${round}`;

/** สกิลติดตัว = รอบล่าสุดที่ไม่เกินรอบนี้ */
function sheetFromHistory(history: StaffEvalRecord[], round: string, fallback: EvalPosition): Sheet {
  const same = history.find((h) => h.round === round);
  if (same) return { position: same.position, skillTrack: asSkillTrack(same.skillTrack), answers: same.answers, skills: same.skills, notes: same.notes || {} };
  const prior = history.filter((h) => h.round < round).at(-1);
  return { position: prior?.position || fallback, skillTrack: asSkillTrack(prior?.skillTrack), answers: emptyAnswers(), skills: prior?.skills || {}, notes: {} };
}

function LevelTag({ r }: { r: SkillResult }) {
  if (r.state === "done") return <span className={`staff-eval__lv staff-eval__lv--${r.level}`}>{r.level}</span>;
  if (r.state === "partial") return <span className="staff-eval__lv">{r.rated}/{r.of}</span>;
  return <span className="staff-eval__lv">–</span>;
}

/** ผลสอบข้อเขียนออนไลน์ที่ตรวจแล้ว — แสดงอย่างเดียว ไม่เข้าคะแนนประเมิน */
export type ExamResultRow = { setId: string; title: string; date: string; result: ExamResult; href: string };

function examDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" }).format(d);
}

export function StaffEvalForm({
  staff,
  initialStaff,
  initialHistory,
  canSave,
  save,
  loadHistory,
  examResults = {},
  initialSessions = [],
  saveSession,
  deleteSession,
  loadSessions,
  loadAuto
}: {
  staff: StaffOption[];
  initialStaff: string;
  initialHistory: StaffEvalRecord[];
  canSave: boolean;
  save: (payload: string) => Promise<SaveResult>;
  loadHistory: (code: string) => Promise<StaffEvalRecord[]>;
  examResults?: Record<string, ExamResultRow[]>;
  initialSessions?: SkillSession[];
  saveSession: (staffCode: string, payload: string) => Promise<SessionResult>;
  deleteSession: (staffCode: string, id: string) => Promise<{ ok: boolean }>;
  loadSessions: (code: string) => Promise<SkillSession[]>;
  /** ตัวเลขส่วน ก ที่ระบบนับเองของคน + รอบนั้น (null = อ่านข้อมูลไม่ได้) */
  loadAuto?: (code: string, round: string) => Promise<AutoSystemAnswers | null>;
}) {
  const [sessions, setSessions] = useState<SkillSession[]>(initialSessions);
  const [ses, setSes] = useState<SessionDraft | null>(null);
  const [sesBusy, setSesBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState("");
  const [code, setCode] = useState(initialStaff);
  const [round, setRound] = useState(thisRound);
  const [history, setHistory] = useState<StaffEvalRecord[]>(initialHistory);
  const [sheet, setSheet] = useState<Sheet>(() => sheetFromHistory(initialHistory, thisRound(), staff.find((s) => s.code === initialStaff)?.position || "pt"));
  const [view, setView] = useState<View>("monthly");
  const [undo, setUndo] = useState<Sheet[]>([]);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [auto, setAuto] = useState<{ key: string; data: AutoSystemAnswers | null; loading: boolean }>({ key: "", data: null, loading: false });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadedKey = useRef("");
  /** ใบตอนเปิด (ก่อนร่างในเครื่อง) — ใช้หาว่าเครื่องนี้แก้ข้อไหน ตอนบันทึกจะทับเฉพาะข้อนั้น */
  const baseSheet = useRef<Sheet | null>(null);

  const say = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2400);
  }, []);

  // hash ↔ view
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as View;
      setView(VIEWS.some((v) => v.id === h) ? h : "monthly");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  // โหลดใบเมื่อเปลี่ยนคนหรือรอบ: ร่างที่ค้างในเครื่อง > ที่บันทึกแล้ว > ยกสกิลจากรอบก่อน
  const applySheet = useCallback((nextCode: string, nextRound: string, hist: StaffEvalRecord[]) => {
    const fallback = staff.find((s) => s.code === nextCode)?.position || "pt";
    let next = sheetFromHistory(hist, nextRound, fallback);
    baseSheet.current = next;
    try {
      const draft = nextCode ? localStorage.getItem(draftKey(nextCode, nextRound)) : null;
      if (draft) {
        const d = JSON.parse(draft) as Sheet | { v: 2; sheet: Sheet; base: Sheet };
        // ร่างแบบใหม่เก็บใบตอนเปิดไว้ด้วย → เอาเฉพาะข้อที่เครื่องนี้แก้มาวางบนข้อมูลล่าสุด (คะแนนที่อีกคนบันทึกระหว่างนั้นไม่หาย)
        if ("v" in d && d.v === 2) next = mergeTouched(next, d.sheet, diffTouched(d.base, d.sheet));
        else next = { ...next, ...d };
      }
    } catch {
      /* ignore */
    }
    loadedKey.current = `${nextCode}:${nextRound}`;
    setSheet(next);
    setUndo([]);
  }, [staff]);

  useEffect(() => {
    applySheet(initialStaff, thisRound(), initialHistory);
  }, [applySheet, initialStaff, initialHistory]);

  // ส่วน ก: ให้ระบบนับตัวเลขของคน + รอบนี้ แล้วเติมช่องที่ยังว่าง (ช่องที่กดไว้แล้วไม่ทับ)
  useEffect(() => {
    const key = `${code}:${round}`;
    if (!code || !loadAuto) return setAuto({ key, data: null, loading: false });
    let live = true;
    setAuto({ key, data: null, loading: true });
    loadAuto(code, round)
      .catch(() => null)
      .then((data) => {
        if (live) setAuto({ key, data, loading: false });
      });
    return () => {
      live = false;
    };
  }, [code, round, loadAuto]);
  useEffect(() => {
    const key = `${code}:${round}`;
    if (!auto.data || auto.key !== key || loadedKey.current !== key) return;
    const ids = itemsFor(systemItems, sheet.position).map((item) => item.id);
    const markKey = `staff-eval-autofill:${key}`;
    let marks = {};
    try {
      marks = JSON.parse(localStorage.getItem(markKey) || "{}");
    } catch {
      /* ignore */
    }
    const res = fillEmptySystem(sheet.answers.system, auto.data, ids, marks);
    if (!res.filled) return;
    try {
      localStorage.setItem(markKey, JSON.stringify(res.marks));
    } catch {
      /* ignore */
    }
    setSheet((s) => ({ ...s, answers: { ...s.answers, system: res.next } }));
  }, [auto, sheet, code, round]);

  // autosave ร่าง
  useEffect(() => {
    if (!code || loadedKey.current !== `${code}:${round}`) return;
    try {
      const base = baseSheet.current;
      const t = base ? diffTouched(base, sheet) : null;
      const dirty = !t || t.skills.length || t.notes.length || t.answers || t.position || t.skillTrack;
      if (dirty) localStorage.setItem(draftKey(code, round), JSON.stringify(base ? { v: 2, sheet, base } : sheet));
      else localStorage.removeItem(draftKey(code, round));
    } catch {
      /* ignore */
    }
  }, [sheet, code, round]);

  // ร่างการสอบที่ยังไม่บันทึก: โหลดเมื่อเปลี่ยนคน · เซฟทุกครั้งที่กด
  useEffect(() => {
    let d: SessionDraft | null = null;
    try {
      const raw = code ? localStorage.getItem(sessionDraftKey(code)) : null;
      if (raw) {
        const p = JSON.parse(raw) as SessionDraft;
        // ร่างก่อนมีระดับ 0 ใช้ 0 = ยังไม่ได้สอบ
        d = { ...p, v: 2, code, scores: p.v === 2 ? p.scores : p.scores.map((x) => (x ? x : null)) };
      }
    } catch {
      /* ignore */
    }
    setSes(d);
  }, [code]);
  useEffect(() => {
    // เขียนเฉพาะร่างของคนที่เลือกอยู่ (กันร่างคนก่อนหลุดไปอยู่กับคนใหม่ตอนสลับ)
    if (!ses || !ses.code || ses.code !== code) return;
    try {
      localStorage.setItem(sessionDraftKey(code), JSON.stringify(ses));
    } catch {
      /* ignore */
    }
  }, [ses, code]);
  function clearSes() {
    setSes(null);
    try {
      if (code) localStorage.removeItem(sessionDraftKey(code));
    } catch {
      /* ignore */
    }
  }

  function startSession(skillId: string) {
    const sk = skills.find((x) => x.id === skillId);
    if (!sk) return clearSes();
    setSes((cur) => (cur && cur.code === code && cur.skillId === skillId ? cur : { v: 2, code, skillId, scores: sk.criteria.map(() => null), note: "", at: cur?.code === code && cur.at ? cur.at : nowLocal() }));
  }

  async function doSaveSession() {
    if (!code || !ses) return;
    const at = new Date(ses.at);
    if (Number.isNaN(at.getTime())) return say("ใส่วันเวลาที่สอบก่อน");
    setSesBusy(true);
    try {
      const res = await saveSession(code, JSON.stringify({ skillId: ses.skillId, scores: ses.scores, note: ses.note, at: at.toISOString() }));
      if (!res.ok) return say(res.error);
      setSessions((list) => [...list, res.session].sort((a, b) => a.at.localeCompare(b.at)));
      clearSes();
      say(`บันทึกผลสอบ ${skills.find((x) => x.id === res.session.skillId)?.name || ""} แล้ว`);
    } catch {
      say("บันทึกไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setSesBusy(false);
    }
  }

  async function doDeleteSession(id: string) {
    if (confirmDel !== id) return setConfirmDel(id);
    setConfirmDel("");
    const res = await deleteSession(code, id).catch(() => ({ ok: false }));
    if (!res.ok) return say("ลบไม่สำเร็จ");
    setSessions((list) => list.filter((x) => x.id !== id));
    say("ลบรายการแล้ว");
  }

  async function pickStaff(next: string) {
    setCode(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("staff", next);
    else url.searchParams.delete("staff");
    window.history.replaceState(null, "", url);
    if (!next) {
      setHistory([]);
      setSessions([]);
      applySheet("", round, []);
      return;
    }
    const [hist, ss] = await Promise.all([loadHistory(next), loadSessions(next)]);
    setHistory(hist);
    setSessions(ss);
    applySheet(next, round, hist);
    if (hist.length) say(`โหลดสกิลล่าสุดของ ${staff.find((s) => s.code === next)?.name || next} แล้ว`);
  }

  function pickRound(next: string) {
    if (!/^\d{4}-\d{2}$/.test(next)) return;
    setRound(next);
    applySheet(code, next, history);
  }

  function change(fn: (s: Sheet) => Sheet) {
    setUndo((u) => [...u.slice(-39), sheet]);
    setSheet((s) => fn(s));
  }

  function doUndo() {
    if (!undo.length) return;
    setSheet(undo[undo.length - 1]);
    setUndo((u) => u.slice(0, -1));
    say("ย้อนกลับแล้ว");
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmReset(false);
      if ((e.metaKey || e.ctrlKey) && e.key === "z" && !/INPUT|TEXTAREA/.test((document.activeElement as HTMLElement | null)?.tagName || "")) {
        e.preventDefault();
        doUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pos = sheet.position;
  const track = asSkillTrack(sheet.skillTrack);
  const trackGroups = skillTracks[track].groups;
  const m = useMemo(() => monthlyScore(pos, sheet.answers), [pos, sheet.answers]);
  const grade = monthlyGrade(m.total, sheet.answers.gate);
  const fix = useMemo(() => monthlyFixList(pos, sheet.answers), [pos, sheet.answers]);
  // โปรไฟล์สกิล ณ สิ้นรอบ = ผลแบบเก่าล่าสุด (ฐาน) + ผลล่าสุดของแต่ละข้อย่อยจากรายการสอบแยก
  const profile = useMemo(() => {
    // ใบแบบเก่าใช้ 0 = ยังไม่ได้ประเมิน (ก่อนมีระดับ 0)
    const old = history.filter((h) => h.round <= round && h.skillsFrom !== "sessions").at(-1)?.skills || {};
    const legacy = Object.fromEntries(Object.entries(old).map(([id, row]) => [id, row.map((v) => (v ? v : null))]));
    return profileFromSessions(sessions, legacy, roundEndIso(round));
  }, [history, sessions, round]);
  const dev = useMemo(() => developmentSteps(track, profile), [track, profile]);
  const recentMonthly = useMemo(
    () => [...history.filter((h) => h.round !== round).map((h) => ({ round: h.round, t: h.monthlyTotal })), { round, t: m.total }]
      .filter((x) => x.round <= round)
      .sort((a, b) => a.round.localeCompare(b.round))
      .map((x) => x.t),
    [history, round, m.total]
  );
  const ready = promotionReadiness(pos, profile, recentMonthly, track);
  const staffName = staff.find((s) => s.code === code)?.name || "";

  async function doSave() {
    if (!code) {
      say("เลือกพนักงานก่อน");
      return;
    }
    setBusy(true);
    try {
      const touched = baseSheet.current ? diffTouched(baseSheet.current, { ...sheet, skillTrack: track }) : undefined;
      const res = await save(JSON.stringify({ staffCode: code, round, position: pos, skillTrack: track, answers: sheet.answers, skills: profile, skillsFrom: "sessions", notes: sheet.notes, touched }));
      if (!res.ok) {
        say(res.error);
        return;
      }
      const nextHistory = [...history.filter((x) => x.id !== res.record.id), res.record].sort((a, b) => a.round.localeCompare(b.round));
      setHistory(nextHistory);
      // ใบที่บันทึกแล้วรวมคะแนนที่อีกคนบันทึกไว้ด้วย — โชว์ของรวมและเริ่มนับการแก้ใหม่จากตรงนี้
      const merged = sheetFromHistory(nextHistory, round, pos);
      baseSheet.current = merged;
      setSheet(merged);
      try {
        localStorage.removeItem(draftKey(code, round));
      } catch {
        /* ignore */
      }
      say(`บันทึกรอบ ${round} ของ ${staffName} แล้ว`);
    } catch {
      say("บันทึกไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  async function doCopy() {
    const lines = [
      `แบบประเมิน ${positions[pos].label} · ${staffName || "-"} · รอบ ${round}`,
      `ผลงานเดือนนี้ ${sheet.answers.gate ? 0 : m.total ?? "-"}/100 (${grade.label}) · จากระบบ ${m.system == null ? "-" : Math.round(m.system)}/50 · หน้าร้าน ${m.observe == null ? "-" : Math.round(m.observe)}/50`
    ];
    if (fix.length) lines.push("ต้องแก้ก่อน:", ...fix.map((f) => `- ${f}`));
    lines.push("สกิลติดตัว:");
    for (const g of trackGroups) {
      const r = groupResult(g, profile);
      lines.push(`- ${groupNames[g]}: ${r.state === "done" ? `ระดับ ${r.level} (${r.score}/100)` : "ยังไม่ครบ"}`);
    }
    if (dev.length) lines.push("ฝึกต่อ:", ...dev.map((d) => `- ${d.skillName} · ${d.criterion} → ${d.next}`));
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      say("คัดลอกแล้ว วางใน LINE ได้เลย");
    } catch {
      say("คัดลอกไม่ได้ในเบราว์เซอร์นี้");
    }
  }

  const sysList = itemsFor(systemItems, pos);
  const obsList = itemsFor(observeItems, pos);
  const skillList = skills.filter((s) => trackGroups.includes(s.group));

  return (
    <div className="staff-eval__wrap">
      <div className="staff-eval__card">
        <div className="staff-eval__who">
          <label className="staff-eval__field">
            <span>พนักงาน</span>
            <select value={code} onChange={(e) => void pickStaff(e.target.value)}>
              <option value="">เลือกพนักงาน</option>
              {staff.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="staff-eval__field">
            <span>รอบประเมิน</span>
            <input type="month" value={round} onChange={(e) => pickRound(e.target.value)} />
          </label>
        </div>
        <div className="staff-eval__field">
          <span>ตำแหน่ง</span>
          <div className="staff-eval__seg">
            {(["pt", "ft"] as EvalPosition[]).map((p) => (
              <button key={p} type="button" aria-pressed={pos === p} onClick={() => change((s) => ({ ...s, position: p }))}>
                {positions[p].label}
              </button>
            ))}
          </div>
        </div>
        <div className="staff-eval__field">
          <span>ชุดสกิลที่สอบ</span>
          <div className="staff-eval__seg">
            {(["full", "new"] as SkillTrack[]).map((t) => (
              <button key={t} type="button" aria-pressed={track === t} onClick={() => change((s) => ({ ...s, skillTrack: t }))}>
                {skillTracks[t].label}
              </button>
            ))}
          </div>
          <small className="staff-eval__muted">{skillTracks[track].hint}</small>
        </div>
        <div className="staff-eval__bar">
          <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={busy || !canSave} onClick={() => void doSave()}>
            {busy ? "กำลังบันทึก…" : "บันทึกรอบนี้"}
          </button>
          <button type="button" className="staff-eval__btn" onClick={() => void doCopy()}>คัดลอกผล</button>
          <button type="button" className="staff-eval__btn" disabled={!undo.length} onClick={doUndo}>ย้อนกลับ</button>
          <button type="button" className="staff-eval__btn" onClick={() => setConfirmReset(true)}>ล้างใบนี้</button>
        </div>
        {!canSave ? <p className="staff-eval__muted">กำลังดูในมุมคนอื่น บันทึกไม่ได้</p> : null}
        {code ? <p className="staff-eval__muted">ร่างบันทึกในเครื่องอัตโนมัติ กด &quot;บันทึกรอบนี้&quot; เพื่อเก็บเข้าระบบให้ทุกคนเห็น</p> : null}
      </div>

      {code ? (
        <div className="staff-eval__card staff-eval__examres">
          <p className="eyebrow">ผลสอบข้อเขียนออนไลน์</p>
          <p className="staff-eval__muted">ดูประกอบเท่านั้น ไม่นับรวมในแบบประเมินนี้</p>
          {(examResults[code] || []).length ? (
            <ul>
              {(examResults[code] || []).map((r) => (
                <li key={r.setId}>
                  <a href={r.href}>
                    <span className="staff-eval__pname">{r.title}</span>
                    <small>{examDate(r.date)}</small>
                    {r.result.passed !== null ? <b>{r.result.overall.percent}%</b> : null}
                  </a>
                  <ExamResultTable result={r.result} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="staff-eval__muted">ยังไม่มีข้อสอบที่ส่งแล้ว</p>
          )}
        </div>
      ) : null}

      <nav className="staff-eval__tabs" aria-label="ส่วนของแบบประเมิน">
        {VIEWS.map((v) => (
          <a key={v.id} href={`#${v.id}`} aria-current={view === v.id ? "page" : undefined}>{v.label}</a>
        ))}
      </nav>

      {view === "monthly" ? (
        <>
          <div className="staff-eval__card staff-eval__sum">
            <div className="staff-eval__big">
              {sheet.answers.gate ? 0 : m.total ?? "–"}
              <small> / 100</small>
            </div>
            <div>
              <span className={`staff-eval__grade staff-eval__grade--${grade.tone}`}>
                {m.total == null && !sheet.answers.gate ? `ประเมินแล้ว ${m.answered} จาก ${m.required} ข้อ` : grade.label}
              </span>
              <div className="staff-eval__parts">
                <span>ผลงานจากระบบ <b>{m.system == null ? "–" : Math.round(m.system)}</b> / 50</span>
                <span>สุ่มดูหน้าร้าน <b>{m.observe == null ? "–" : Math.round(m.observe)}</b> / 50</span>
              </div>
            </div>
            {fix.length ? (
              <div className="staff-eval__fix">
                <b>ต้องแก้ก่อน (ข้อที่ได้น้อยสุด)</b>
                <ul>{fix.map((f) => <li key={f}>{f}</li>)}</ul>
              </div>
            ) : null}
          </div>

          <section className="staff-eval__sec">
            <p className="eyebrow">ส่วน ก · 50 คะแนน</p>
            <h3>ผลงานจากระบบ</h3>
            <p className="staff-eval__muted">ระบบนับตัวเลขของน้องจาก SOP แล้วลงช่องให้เอง ใต้แต่ละข้อบอกว่านับได้เท่าไรจากหน้าไหน ถ้าเห็นว่าไม่ตรงกดช่องอื่นทับได้ ทุกข้อเต็ม 4 แล้วเฉลี่ยเป็น 50 คะแนน ข้อที่เดือนนี้ไม่มีงานระบบไม่เอามาคิด</p>
            {auto.loading ? <p className="staff-eval__auto" role="status">กำลังนับตัวเลขจากระบบ</p> : null}
            {!auto.loading && code && !auto.data ? <p className="staff-eval__auto is-manual" role="status">อ่านตัวเลขจากระบบไม่ได้ในตอนนี้ กดช่องเองไปก่อนได้</p> : null}
            {sysList.map((item) => {
              const v = sheet.answers.system[item.id];
              const na = v === "na";
              const sys = auto.key === `${code}:${round}` ? auto.data?.[item.id] : undefined;
              const differs = sys != null && sys.value != null && v != null && v !== sys.value;
              return (
                <div key={item.id} className={`staff-eval__item${na ? " is-off" : ""}`}>
                  <div className="staff-eval__ihead">
                    <div>
                      <h4>{item.title}</h4>
                      <span className="staff-eval__muted">{item.source}</span>
                    </div>
                    <span className="staff-eval__pts"><b>{v == null || na ? "–" : 4 - v}</b> / 4</span>
                  </div>
                  <p className="staff-eval__muted">{item.unit}</p>
                  {sys ? (
                    <div className={`staff-eval__auto${sys.value == null ? " is-manual" : ""}`}>
                      <p>
                        <b>{sys.value == null ? "ต้องกดเอง" : "ระบบนับ"}</b> {sys.detail} <a href={sys.href} target="_blank" rel="noreferrer">ดูที่มา</a>
                      </p>
                      {sys.lines.length ? <ul>{sys.lines.slice(0, 6).map((line) => <li key={line}>{line}</li>)}</ul> : null}
                      {differs ? (
                        <p>
                          ตอนนี้เลือกไม่ตรงกับที่ระบบนับ{" "}
                          <button type="button" onClick={() => change((s) => ({ ...s, answers: { ...s.answers, system: { ...s.answers.system, [item.id]: sys.value } } }))}>ใช้ค่าที่ระบบนับ</button>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="staff-eval__opts">
                    {item.options.map((o, k) => (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={v === k}
                        onClick={() => change((s) => ({ ...s, answers: { ...s.answers, system: { ...s.answers.system, [item.id]: s.answers.system[item.id] === k ? null : k } } }))}
                      >
                        {o}
                        <small>{4 - k} คะแนน</small>
                      </button>
                    ))}
                  </div>
                  {item.allowNA ? (
                    <label className="staff-eval__na">
                      <input type="checkbox" checked={na} onChange={(e) => change((s) => ({ ...s, answers: { ...s.answers, system: { ...s.answers.system, [item.id]: e.target.checked ? "na" : null } } }))} />
                      ไม่มีงานนี้เดือนนี้
                    </label>
                  ) : null}
                </div>
              );
            })}
          </section>

          <section className="staff-eval__sec">
            <p className="eyebrow">ส่วน ข · 50 คะแนน</p>
            <h3>สุ่มดูหน้าร้าน (ดูด้วยตา)</h3>
            <p className="staff-eval__muted">ดูจากกล้องหรือยืนดู 3 รอบในเดือน รอบละ 10 นาที ติ๊กข้อที่เห็นน้องทำถูก <b>อย่างน้อย 2 จาก 3 รอบ</b></p>
            {obsList.map((item) => {
              const v = sheet.answers.observe[item.id];
              const na = v === "na";
              const arr = Array.isArray(v) ? v : [];
              return (
                <div key={item.id} className={`staff-eval__item${na ? " is-off" : ""}`}>
                  <div className="staff-eval__ihead">
                    <h4>{item.title}</h4>
                    <span className="staff-eval__pts"><b>{na ? "–" : arr.filter(Boolean).length}</b> / 4</span>
                  </div>
                  <div className="staff-eval__ticks">
                    {item.checks.map((label, k) => (
                      <label key={label} className={arr[k] ? "is-on" : undefined}>
                        <input
                          type="checkbox"
                          checked={!!arr[k]}
                          onChange={(e) =>
                            change((s) => {
                              const cur = s.answers.observe[item.id];
                              const next = Array.isArray(cur) ? [...cur] : [false, false, false, false];
                              next[k] = e.target.checked;
                              return { ...s, answers: { ...s.answers, observe: { ...s.answers.observe, [item.id]: next } } };
                            })
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  {item.allowNA ? (
                    <label className="staff-eval__na">
                      <input type="checkbox" checked={na} onChange={(e) => change((s) => ({ ...s, answers: { ...s.answers, observe: { ...s.answers.observe, [item.id]: e.target.checked ? "na" : null } } }))} />
                      ไม่มีงานนี้เดือนนี้
                    </label>
                  ) : null}
                </div>
              );
            })}
          </section>

          <section className="staff-eval__sec">
            <p className="eyebrow">ข้อตัดสิน</p>
            <h3>ความซื่อสัตย์</h3>
            <div className="staff-eval__item staff-eval__gate">
              <label className={`staff-eval__ticks-one${sheet.answers.gate ? " is-on" : ""}`}>
                <input type="checkbox" checked={sheet.answers.gate} onChange={(e) => change((s) => ({ ...s, answers: { ...s.answers, gate: e.target.checked } }))} />
                <span>เดือนนี้มีส่วนต่างเงินหรือสต็อกที่น้องอธิบายไม่ได้ หรือบันทึกเท็จ</span>
              </label>
              <p className="staff-eval__muted">ติ๊กข้อนี้ ใบนี้ไม่ผ่านทันทีไม่ว่าคะแนนเท่าไหร่ และส่งเรื่องให้ผู้บริหารคุยต่อ</p>
            </div>
          </section>
        </>
      ) : null}

      {view === "skills" ? (
        <>
          <div className="staff-eval__card">
            <p className="eyebrow">โปรไฟล์สกิล</p>
            <h3>สกิลของ{staffName ? ` ${staffName}` : "น้อง"} · {positions[pos].label}</h3>
            <p className="staff-eval__muted">ระดับ 1–4 คิดจากทุกข้อย่อย · คะแนนเต็ม 100 = ทุกข้อย่อยได้ 4 · เป้าทุกสกิลระดับ {TARGET_LEVEL} · {skillTracks[track].label}</p>
            <div className="staff-eval__prof">
              {trackGroups.map((g) => {
                const r = groupResult(g, profile);
                const score = r.state === "done" ? r.score : r.state === "partial" ? Math.round((r.avg / 4) * 100) : null;
                const name = groupNames[g] + (g === "game" && r.skillId ? ` · ${skills.find((s) => s.id === r.skillId)?.name.split("· ")[1]}` : "");
                return (
                  <div key={g} className="staff-eval__prow">
                    <span className="staff-eval__pname" title={name}>{name}</span>
                    <LevelTag r={r} />
                    <span className="staff-eval__meter"><i style={{ width: `${score || 0}%` }} /></span>
                    <span className="staff-eval__pstat">
                      {score != null ? <b>{score}/100</b> : null}{" "}
                      {r.state === "done" ? (
                        r.level >= TARGET_LEVEL ? <span className="staff-eval__st staff-eval__st--ok">ถึงเป้า</span> : <span className="staff-eval__st staff-eval__st--low">ต่ำกว่าเป้า</span>
                      ) : (
                        <span className="staff-eval__st">{r.state === "partial" ? "ประเมินไม่ครบ" : "ยังไม่ประเมิน"}</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className={`staff-eval__ready${ready.ready ? " is-ready" : ""}`}>{ready.text}{ready.ready ? " → พร้อมคุยเลื่อนตำแหน่ง" : ""}</p>
          </div>

          <div className="staff-eval__card">
            <p className="eyebrow">ต้องพัฒนาอะไรต่อ</p>
            <h3>3 ข้อที่ควรฝึกก่อน</h3>
            <p className="staff-eval__muted">เลือกข้อที่ต่ำกว่าเป้าก่อน แล้วค่อยข้อที่ได้น้อยสุด ช่องเขียวคือสิ่งที่น้องต้องทำให้ได้ในรอบหน้า</p>
            {dev.length ? (
              dev.map((d) => (
                <div key={`${d.skillId}-${d.criterion}`} className="staff-eval__dv">
                  <b className="staff-eval__dvt">{d.skillName} · {d.criterion}</b>
                  <div className="staff-eval__now"><small>ตอนนี้ ระดับ {d.current}</small>{d.now}</div>
                  <div className="staff-eval__next"><small>รอบหน้าต้องได้ ระดับ {d.current + 1}</small>{d.next}</div>
                </div>
              ))
            ) : (
              <p className="staff-eval__muted">ยังไม่มีข้อมูล กดให้คะแนนสกิลด้านล่างก่อน</p>
            )}
          </div>

          <section className="staff-eval__sec">
            <p className="eyebrow">บันทึกการสอบ</p>
            <h3>สอบครั้งนี้</h3>
            <p className="staff-eval__muted">เลือกสกิลที่สอบ แล้วกดระดับเฉพาะข้อย่อยที่สอบครั้งนี้ ถ้าสอบแล้วทำไม่ได้เลยกด "ระดับ 0" ข้อที่ยังไม่ได้สอบไม่ต้องกด วันอื่นค่อยมาสอบต่อ คะแนนเดิมยังติดตัวอยู่ ระบบเก็บว่าใครสอบ สกิลไหน วันเวลาไหน และใครเป็นคนคุมสอบ</p>
            {!code ? (
              <p className="staff-eval__muted">เลือกพนักงานก่อน</p>
            ) : (
              <>
                <label className="staff-eval__field">
                  <span>สกิลที่สอบ</span>
                  <select value={ses && ses.code === code ? ses.skillId : ""} onChange={(e) => (e.target.value ? startSession(e.target.value) : clearSes())}>
                    <option value="">เลือกสกิล</option>
                    {skillList.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                {ses && ses.code === code ? (() => {
                  const s = skills.find((x) => x.id === ses.skillId);
                  if (!s) return null;
                  const latest = profile[s.id] || [];
                  const rated = ses.scores.filter((v) => v !== null && v !== undefined).length;
                  return (
                    <div className="staff-eval__skb">
                      <label className="staff-eval__field">
                        <span>วันเวลาที่สอบ</span>
                        <input type="datetime-local" value={ses.at} onChange={(e) => setSes({ ...ses, at: e.target.value })} />
                      </label>
                      <p className="staff-eval__exam"><b>โจทย์</b> {s.exam}</p>
                      {s.id === "plan" ? <a className="staff-eval__btn" href="/admin/plan-exam" target="_blank" rel="noreferrer">เปิดโจทย์จากข้อมูลจริงของสาขา</a> : null}
                      {s.criteria.map((cr, i) => {
                        const v = ses.scores[i] ?? null;
                        return (
                          <div key={cr.name} className="staff-eval__crit">
                            <b>{cr.name}</b>
                            <span className="staff-eval__muted">{cr.how}{latest[i] != null ? ` · ผลล่าสุด ระดับ ${latest[i]}` : ""}</span>
                            <div className="staff-eval__lvls">
                              {[LEVEL_ZERO_TEXT, ...cr.levels].map((t, k) => (
                                <button
                                  key={k}
                                  type="button"
                                  className={k === 0 ? "is-zero" : undefined}
                                  aria-pressed={v === k}
                                  onClick={() => {
                                    const scores = [...ses.scores];
                                    scores[i] = scores[i] === k ? null : k;
                                    setSes({ ...ses, scores });
                                  }}
                                >
                                  <small>ระดับ {k}</small>
                                  {t}
                                </button>
                              ))}
                            </div>
                            {v !== null && v < 4 ? <p className="staff-eval__nextstep"><b>ขั้นต่อไป</b> {cr.levels[v]}</p> : null}
                          </div>
                        );
                      })}
                      <label className="staff-eval__field">
                        <span>หลักฐาน / สิ่งที่เห็น (ไม่บังคับ)</span>
                        <textarea value={ses.note} placeholder="เช่น บทที่ 2 เสนอการ์ดเกินงบ 300 บาท" onChange={(e) => setSes({ ...ses, note: e.target.value })} />
                      </label>
                      <div className="staff-eval__bar">
                        <button type="button" className="staff-eval__btn staff-eval__btn--primary" disabled={sesBusy || !canSave || !rated} onClick={() => void doSaveSession()}>
                          {sesBusy ? "กำลังบันทึก…" : `บันทึกผลสอบครั้งนี้ (${rated}/${s.criteria.length} ข้อ)`}
                        </button>
                        <button type="button" className="staff-eval__btn" onClick={clearSes}>ยกเลิก</button>
                      </div>
                    </div>
                  );
                })() : null}
              </>
            )}
          </section>

          <section className="staff-eval__sec">
            <p className="eyebrow">ประวัติการสอบ</p>
            <h3>สอบไปแล้ว{staffName ? `ของ ${staffName}` : ""}</h3>
            {!sessions.length ? (
              <p className="staff-eval__muted">ยังไม่มีรายการ</p>
            ) : (
              [...sessions].reverse().map((x) => {
                const s = skills.find((k) => k.id === x.skillId);
                return (
                  <div key={x.id} className="staff-eval__ses">
                    <div className="staff-eval__ses-h">
                      <b>{s?.name || x.skillId}</b>
                      <span className="staff-eval__muted">{sessionTime(x.at)} · คุมสอบ {x.by}</span>
                    </div>
                    <p className="staff-eval__ses-l">
                      {s?.criteria.map((cr, i) => (x.scores[i] != null ? <span key={cr.name}>{cr.name} <b>{x.scores[i]}</b></span> : null))}
                    </p>
                    {x.note ? <p className="staff-eval__muted">{x.note}</p> : null}
                    {canSave ? (
                      <button type="button" className={`staff-eval__btn${confirmDel === x.id ? " staff-eval__btn--danger" : ""}`} onClick={() => void doDeleteSession(x.id)}>
                        {confirmDel === x.id ? "กดอีกครั้งเพื่อลบ" : "ลบรายการนี้"}
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </section>
        </>
      ) : null}

      {view === "history" ? (
        <div className="staff-eval__card">
          <p className="eyebrow">ประวัติที่บันทึกไว้</p>
          <h3>ประวัติ{staffName ? `ของ ${staffName}` : ""}</h3>
          {!code ? (
            <p className="staff-eval__muted">เลือกพนักงานก่อน</p>
          ) : !history.length ? (
            <p className="staff-eval__muted">ยังไม่เคยบันทึก</p>
          ) : (
            [...history].reverse().map((h) => {
              const g = monthlyGrade(h.monthlyTotal, h.answers.gate);
              return (
                <div key={h.id} className="staff-eval__hr">
                  <span><b>{h.round}</b><br /><span className="staff-eval__muted">{positions[h.position].label}{asSkillTrack(h.skillTrack) === "new" ? " · พนักงานใหม่" : ""} · {h.by}</span></span>
                  <span>{h.monthlyTotal ?? "–"}/100 <span className={`staff-eval__grade staff-eval__grade--${g.tone}`}>{g.label}</span></span>
                  <span className="staff-eval__trend">
                    {skillTracks[asSkillTrack(h.skillTrack)].groups.map((gid) => {
                      const r = groupResult(gid, h.skills);
                      return <span key={gid}>{groupNames[gid].split(" (")[0]} <b>{r.state === "done" ? r.level : "–"}</b></span>;
                    })}
                  </span>
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {view === "howto" ? (
        <div className="staff-eval__card staff-eval__howto">
          <h3>ใช้ยังไง</h3>
          <ol>
            <li>เลือกพนักงานและรอบ ถ้าเคยประเมินแล้ว สกิลล่าสุดจะโหลดมาให้เอง</li>
            <li><b>ผลงานเดือนนี้</b> ส่วน ก เปิดตัวเลขใน SOP แล้วกดช่องที่ตรง ส่วน ข สุ่มดูหน้าร้าน 3 รอบ ติ๊กข้อที่เห็นทำถูกอย่างน้อย 2 รอบ</li>
            <li><b>สกิลติดตัว</b> ตรง "สอบครั้งนี้" เลือกสกิล ใส่วันเวลา ให้โจทย์ แล้วกดระดับเฉพาะข้อที่สอบ กด <b>บันทึกผลสอบครั้งนี้</b> 1 ครั้งต่อการสอบ 1 ครั้ง สอบไม่จบวันนี้ค่อยมาต่อวันหลังได้ คนคุมสอบหลายคนบันทึกพร้อมกันได้</li>
            <li>กด <b>บันทึกรอบนี้</b> แล้วกด <b>คัดลอกผล</b> ไปวางใน LINE เพื่อคุยกับน้อง</li>
          </ol>
          <h3>เกรดผลงานรายเดือน (ร่าง ยังไม่ผูกเงิน)</h3>
          <p>90–100 ดีมาก · 80–89 ดี · 70–79 ผ่าน · 60–69 ต้องปรับ · ต่ำกว่า 60 คุยและวางแผนแก้ทันที · ติ๊กข้อความซื่อสัตย์ = ไม่ผ่านทั้งใบ</p>
          <h3>ระดับสกิล</h3>
          <ul>
            <li>ระดับ 0 ยังทำไม่ได้: มีข้อย่อยที่ได้ 0 (สอบแล้วไม่ได้คะแนนในส่วนนั้นเลย)</li>
            <li>ระดับ 1 เริ่มต้น: ยังมีข้อย่อยที่ได้ 1</li>
            <li>ระดับ 2 ทำเองได้: ทุกข้อย่อยได้ 2 ขึ้นไป</li>
            <li>ระดับ 3 เก่ง: เฉลี่ย 3 ขึ้นไป และไม่มีข้อไหนต่ำกว่า 2</li>
            <li>ระดับ 4 ครู: เฉลี่ย 3.5 ขึ้นไป ทุกข้อ 3 ขึ้นไป และทำงานระดับผู้จัดการในเรื่องนั้นได้จริง</li>
          </ul>
          <h3>เป้าของแต่ละตำแหน่ง (ร่าง)</h3>
          <ul>
            <li><b>ชั่วคราว</b> การขายและดูแลลูกค้า ระดับ 2 และความรู้เกมอย่างน้อย 1 เกม ระดับ 2 · พร้อมขึ้น<b>ประจำ</b> เมื่อถึงเป้าสกิลและผลงาน 80 ขึ้นไป 3 รอบล่าสุด (ตามมาสเตอร์แพลน)</li>
            <li><b>ประจำ</b> ระดับ 2 ครบ 6 สกิล · พร้อมขึ้น<b>ผู้จัดการสาขา</b> เมื่อระดับ 4 ครบทั้ง 6 สกิล (ทำงานระดับผู้จัดการได้ทุกด้าน)</li>
          </ul>
          <p className="staff-eval__muted">แก้เกณฑ์ ข้อความ หรือเป้าได้ที่ไฟล์ lib/staff-eval-criteria.ts ไฟล์เดียว</p>
        </div>
      ) : null}

      {confirmReset ? (
        <div className="staff-eval__dlg" role="dialog" aria-modal="true" aria-labelledby="staff-eval-reset">
          <div>
            <h3 id="staff-eval-reset">ล้างใบนี้?</h3>
            <p className="staff-eval__muted">คะแนนที่กดในรอบนี้จะถูกล้าง สกิลกลับไปเป็นของรอบก่อน ประวัติที่บันทึกแล้วยังอยู่ กดย้อนกลับได้</p>
            <div className="staff-eval__bar">
              <button type="button" className="staff-eval__btn" onClick={() => setConfirmReset(false)}>ยกเลิก</button>
              <button
                type="button"
                className="staff-eval__btn staff-eval__btn--danger"
                onClick={() => {
                  setConfirmReset(false);
                  const prior = history.filter((h) => h.round < round).at(-1);
                  change((s) => ({ position: s.position, skillTrack: s.skillTrack, answers: emptyAnswers(), skills: prior?.skills || {}, notes: {} }));
                  say("ล้างใบแล้ว กดย้อนกลับได้");
                }}
              >
                ล้างใบนี้
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div className={`staff-eval__toast${toast ? " is-show" : ""}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
