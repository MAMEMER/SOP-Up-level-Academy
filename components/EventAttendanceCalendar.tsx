"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type React from "react";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import type { EventAttendanceReport } from "../lib/event-attendance-server.ts";
import { addDays, type DayEvent, type RosterPerson } from "../lib/event-attendance.ts";
import { GAMES, type Game } from "../lib/team-targets.ts";

const GAME_NAMES: Record<Game, string> = { pokemon: "Pokémon", lorcana: "Lorcana", riftbound: "Riftbound", monsnatch: "Monsnatch" };
const GAME_LOGOS: Partial<Record<Game, string>> = { pokemon: "/games/pokemon.png", lorcana: "/games/lorcana.png", riftbound: "/games/riftbound.png" };
const SOURCE_NAMES: Record<string, string> = { gym: "Gym Battle", gbl: "งานครั้งเดียว", tactic: "Tactic Deck", riftbound: "Riftbound", lorcana: "Lorcana", eidolon: "Eidolon" };
const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const WEEKDAYS = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];

const bangkokMonth = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const monthLabel = (month: string) => { const [y, m] = month.split("-").map(Number); return `${TH_MONTHS[m - 1]} ${y + 543}`; };
const shortDate = (date: string) => `${Number(date.slice(8))} ${TH_MONTHS_SHORT[Number(date.slice(5, 7)) - 1]}`;
const fmt = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 1 });

function GameMark({ game }: { game: Game }) {
  const src = GAME_LOGOS[game];
  return src ? <img className="ea-logo" src={src} alt="" width={32} height={16} /> : <span className={`ea-dot ea-dot--${game}`} aria-hidden="true" />;
}

function PayActions({ person, onMarkPaid }: { person: RosterPerson; onMarkPaid: (ref: string) => Promise<void> }) {
  const [step, setStep] = useState<"idle" | "confirm" | "saving">("idle");
  const [err, setErr] = useState("");
  if (person.paid) return null;
  return (
    <span className="ea-roster__actions">
      {person.slipUrl && <a className="ea-smallbtn" href={person.slipUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> ดูสลิป</a>}
      {person.ref && step !== "confirm" && (
        <button type="button" className="ea-smallbtn ea-smallbtn--ok" disabled={step === "saving"} onClick={() => { setErr(""); setStep("confirm"); }}>
          {step === "saving" ? <Loader2 size={14} className="ea-spin" /> : <Check size={14} />} {step === "saving" ? "กำลังบันทึก…" : "จ่ายแล้ว"}
        </button>
      )}
      {person.ref && step === "confirm" && (
        <>
          <button type="button" className="ea-smallbtn ea-smallbtn--ok is-strong" onClick={async () => {
            setStep("saving");
            try { await onMarkPaid(person.ref); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStep("idle"); }
          }}><Check size={14} /> ยืนยันว่าเงินเข้าแล้ว</button>
          <button type="button" className="ea-smallbtn" onClick={() => setStep("idle")}>ยกเลิก</button>
        </>
      )}
      {!person.ref && <span className="ea-muted ea-roster__hint">ตรวจในชีต Lorcana</span>}
      {err && <span className="ea-roster__err">{err}</span>}
    </span>
  );
}

function RosterPanel({ date, order, people, error, store, storeOk, onClose, onMarkPaid }: {
  date: string; order: number; people: RosterPerson[] | null; error: string;
  store: Partial<Record<Game, number>>; storeOk: boolean; onClose: () => void; onMarkPaid: (ref: string) => Promise<void>;
}) {
  const groups = new Map<string, RosterPerson[]>();
  for (const p of people || []) groups.set(p.title, [...(groups.get(p.title) || []), p]);
  return (
    <div className="ea-roster" style={{ "--o": order } as React.CSSProperties} role="region" aria-label={`รายชื่อ ${shortDate(date)}`}>
      <div className="ea-roster__head">
        <h3>รายชื่อวันที่ {shortDate(date)}</h3>
        <button type="button" className="ea-iconbtn" onClick={onClose} aria-label="ปิดรายชื่อ"><X size={18} /></button>
      </div>
      {error && <p className="ea-alert"><AlertTriangle size={16} /> {error}</p>}
      {!people && !error && <p className="ea-muted">กำลังโหลดรายชื่อ…</p>}
      {people && people.length === 0 && <p className="ea-muted">ไม่มีคนสมัครผ่านเว็บวันนี้</p>}
      <div className="ea-roster__groups">
        {[...groups.entries()].map(([title, list]) => {
          const paid = list.filter((p) => p.paid).length;
          const game = list[0].game;
          return (
            <section key={title} className="ea-roster__group">
              <p className="ea-roster__title">
                <GameMark game={game} /> <strong>{title}</strong>
                <span className="ea-muted">จ่ายแล้ว {paid}{list.some((p) => !p.paid && !p.played) ? ` · รอตรวจ ${list.filter((p) => !p.paid && !p.played).length}` : ""}{list.some((p) => !p.paid && p.played) ? ` · มาเล่นแต่ไม่อยู่ในระบบ ${list.filter((p) => !p.paid && p.played).length}` : ""}{storeOk ? ` · ขายหน้าร้าน ${store[game] || 0}` : ""}</span>
              </p>
              <ol className="ea-roster__list">
                {list.map((p, i) => (
                  <li key={`${p.name}-${p.phoneTail}-${i}`} className={p.paid ? "" : "is-pending"}>
                    <span className="ea-roster__name">{p.name}{p.fullName && <span className="ea-muted"> · {p.fullName}</span>}</span>
                    {p.phoneTail && <span className="ea-roster__phone">…{p.phoneTail}</span>}
                    <span className={`ea-roster__status${p.paid ? " is-paid" : ""}${!p.paid && p.played ? " is-off" : ""}`}>{p.status}</span>
                    {p.played === false && <span className="ea-roster__played">ไม่มีชื่อในโต๊ะ</span>}
                    <PayActions person={p} onMarkPaid={onMarkPaid} />
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

const STATUS_TEXT = { passed: "ผ่านแล้ว", failed: "ไม่ผ่าน", open: "ยังไม่ผ่าน", no_target: "ยังไม่ตั้งเป้า" } as const;

export function EventAttendanceCalendar() {
  const [month, setMonth] = useState(bangkokMonth);
  const [report, setReport] = useState<EventAttendanceReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [roster, setRoster] = useState<{ date: string; people: RosterPerson[] } | null>(null);
  const [rosterError, setRosterError] = useState("");

  const toggleDay = useCallback(async (date: string) => {
    if (openDay === date) { setOpenDay(null); return; }
    setOpenDay(date);
    setRosterError("");
    if (roster?.date === date) return;
    setRoster(null);
    await fetchRoster(date);
  }, [openDay, roster]);

  const fetchRoster = useCallback(async (date: string) => {
    try {
      const res = await fetch(`/api/event-attendance?date=${date}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || "โหลดไม่ได้");
      setRoster({ date, people: data.people });
    } catch (e) {
      setRosterError(e instanceof Error ? e.message : String(e));
    }
  }, []);


  const load = useCallback(async (m: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/event-attendance?month=${m}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || "โหลดไม่ได้");
      setReport(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(month); setOpenDay(null); }, [month, load]);

  const markPaid = useCallback(async (ref: string) => {
    const res = await fetch("/api/event-attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark-paid", ref }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || "บันทึกไม่สำเร็จ");
    if (openDay) await fetchRoster(openDay);
    void load(month);
  }, [openDay, fetchRoster, load, month]);

  const shown = report && report.month === month ? report : null;
  const games = shown
    ? GAMES.filter((g) => shown.verdicts.find((v) => v.game === g)?.target || shown.events.some((e) => e.game === g))
    : [];
  const eventsByDay = new Map<string, DayEvent[]>();
  for (const e of shown?.events || []) eventsByDay.set(e.date, [...(eventsByDay.get(e.date) || []), e]);
  const failedSources = (shown?.sources || []).filter((s) => !s.ok);

  return (
    <section className="ea" aria-busy={loading}>
      <Link href="/admin" className="back-link">← หน้าเจ้าของ</Link>
      <p className="eyebrow">กิจกรรม</p>
      <h1 className="ea-title">คนเข้ากิจกรรม</h1>
      <p className="ea-sub">ตัวเลขหลัก = คนที่อยู่ในระบบเว็บและจ่ายแล้ว (สมัครเองหน้าเว็บ หรือแอดมินกดรับเงินหน้าโต๊ะ) · ตัวแดงเอาไว้เทียบ: "มาเล่น" = คนในโต๊ะ pairing, "ขายหน้าร้าน" = ค่าเข้าที่ขายในเครื่อง StoreHub — ถ้าทุกคนเข้าระบบเว็บ ตัวเลขจะเท่ากันหมด</p>

      <div className="ea-monthbar">
        <button type="button" className="ea-iconbtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="เดือนก่อน"><ChevronLeft size={20} /></button>
        <h2 className="ea-month">{monthLabel(month)}</h2>
        <button type="button" className="ea-iconbtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="เดือนถัดไป" disabled={month >= bangkokMonth()}><ChevronRight size={20} /></button>
        {month !== bangkokMonth() && <button type="button" className="ea-textbtn" onClick={() => setMonth(bangkokMonth())}>เดือนนี้</button>}
        <button type="button" className="ea-iconbtn ea-refresh" onClick={() => void load(month)} aria-label="โหลดใหม่" disabled={loading}><RefreshCw size={18} className={loading ? "ea-spin" : ""} /></button>
      </div>

      {error && <p className="ea-alert"><AlertTriangle size={16} /> โหลดข้อมูลไม่ได้: {error}</p>}
      {!shown && loading && <p className="ea-muted">กำลังดึงรายชื่อจากระบบสมัคร… (ครั้งแรกอาจใช้เวลา 20–30 วินาที)</p>}
      {failedSources.length > 0 && <p className="ea-alert"><AlertTriangle size={16} /> ชีตสมัครยังไม่ตอบ: {failedSources.map((s) => SOURCE_NAMES[s.id] || s.id).join(", ")} — ตัวเลขเกมนั้นอาจขาด กดโหลดใหม่อีกครั้ง</p>}
      {shown && !shown.store.ok && <p className="ea-muted">เทียบ StoreHub ไม่ได้ ({shown.store.message})</p>}

      {shown && (
        <>
          <div className="ea-verdicts">
            {games.map((g) => {
              const v = shown.verdicts.find((x) => x.game === g)!;
              return (
                <div key={g} className={`ea-verdict ea-verdict--${v.status}`}>
                  <p className="ea-verdict__game"><GameMark game={g} /> {GAME_NAMES[g]}</p>
                  <p className="ea-verdict__avg"><strong>{fmt(v.average)}</strong> คน/สัปดาห์</p>
                  <p className="ea-verdict__meta">
                    {v.target > 0 ? <>เป้า {v.target} คน/สัปดาห์ · ผ่าน {v.weeksPassed} จาก {v.passWeeks} สัปดาห์ที่ต้องได้</> : "ยังไม่ได้ตั้งเป้าเกมนี้"}
                  </p>
                  <p className="ea-verdict__meta">รวมทั้งเดือน {fmt(v.total)} คน · เฉลี่ยจาก {v.weeksCounted} สัปดาห์ที่จบแล้ว</p>
                  <span className="ea-pill">{STATUS_TEXT[v.status]}</span>
                </div>
              );
            })}
          </div>
          {!shown.hasTargets && <p className="ea-muted">เดือนนี้ยังไม่ได้ตั้งเป้า — ตั้งได้ที่ <Link href="/admin/team-targets">เป้าทีมและกองทุน</Link></p>}

          <div className="ea-cal" role="table" aria-label={`ปฏิทินคนเข้ากิจกรรม ${monthLabel(month)}`}>
            <div className="ea-head" role="row">
              {WEEKDAYS.map((d) => <span key={d} role="columnheader">{d}</span>)}
              <span role="columnheader">รวมสัปดาห์</span>
            </div>
            {shown.weeks.map((w) => {
              const days = Array.from({ length: 7 }, (_, i) => addDays(w.monday, i));
              const other = w.month !== month;
              return (
                <div key={w.monday} className={`ea-week${w.future ? " is-future" : ""}`} role="row">
                  {days.map((d) => {
                    const list = eventsByDay.get(d) || [];
                    const store = shown.storeByDay[d] || {};
                    const webByGame: Partial<Record<Game, number>> = {};
                    for (const e of list) webByGame[e.game] = (webByGame[e.game] || 0) + e.paid;
                    const played = shown.playedByDay[d] || {};
                    // เกมที่โต๊ะ pairing หรือ StoreHub ไม่ตรงกับยอดในระบบเว็บ
                    const checks = d > shown.today ? [] : GAMES.flatMap((g) => {
                      const official = webByGame[g] || 0;
                      const p = played[g];
                      const st = shown.store.ok ? store[g] || 0 : official;
                      const playDiff = p ? p.played !== official || p.notInSystem > 0 : false;
                      return playDiff || st !== official ? [{ g, official, p, st, playDiff, storeDiff: st !== official }] : [];
                    });
                    const empty = list.length === 0 && checks.length === 0;
                    const clickable = list.length > 0 || Object.keys(played).length > 0;
                    return (
                      <div
                        key={d}
                        role="cell"
                        style={{ "--o": days.indexOf(d) * 2 } as React.CSSProperties}
                        className={`ea-day${d.slice(0, 7) !== month ? " is-out" : ""}${d === shown.today ? " is-today" : ""}${empty ? " is-empty" : ""}${clickable ? " is-clickable" : ""}${openDay === d ? " is-open" : ""}`}
                        tabIndex={clickable ? 0 : undefined}
                        aria-expanded={clickable ? openDay === d : undefined}
                        aria-label={clickable ? `ดูรายชื่อ ${shortDate(d)}` : undefined}
                        onClick={clickable ? () => void toggleDay(d) : undefined}
                        onKeyDown={clickable ? (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); void toggleDay(d); } } : undefined}
                      >
                        <p className="ea-day__date"><span className="ea-day__wd">{WEEKDAYS[days.indexOf(d)]}</span> {shortDate(d)}</p>
                        {list.map((e) => (
                          <p key={e.title} className="ea-event" title={e.title}>
                            <GameMark game={e.game} />
                            <span className="ea-event__name">{e.title}</span>
                            <strong>{e.paid}</strong>
                            {e.pending > 0 && <span className="ea-pending">+{e.pending} รอตรวจ</span>}
                          </p>
                        ))}
                        {checks.map((c) => (
                          <p key={c.g} className="ea-check">
                            <GameMark game={c.g} />
                            {c.p && <span className={c.playDiff ? "is-off" : ""}>มาเล่น {c.p.played}{c.p.notInSystem > 0 && <> (ไม่อยู่ในระบบ {c.p.notInSystem})</>}</span>}
                            {shown.store.ok && <span className={c.storeDiff ? "is-off" : ""}>ขายหน้าร้าน {c.st}</span>}
                          </p>
                        ))}
                      </div>
                    );
                  })}
                  {openDay && days.includes(openDay) && (
                    <RosterPanel
                      date={openDay}
                      order={days.indexOf(openDay) * 2 + 1}
                      people={roster?.date === openDay ? roster.people : null}
                      error={rosterError}
                      store={shown.storeByDay[openDay] || {}}
                      storeOk={shown.store.ok}
                      onClose={() => setOpenDay(null)}
                      onMarkPaid={markPaid}
                    />
                  )}
                  <div role="cell" className={`ea-sum${other ? " is-other" : ""}`}>
                    <p className="ea-sum__label">
                      {shortDate(w.monday)} – {shortDate(addDays(w.monday, 6))}
                      {w.inProgress && <span className="ea-tag">กำลังนับ</span>}
                      {other && <span className="ea-tag">นับให้ {TH_MONTHS_SHORT[Number(w.month.slice(5)) - 1]}</span>}
                    </p>
                    {w.future ? <p className="ea-muted">ยังไม่ถึง</p> : games.map((g) => {
                      const v = shown.verdicts.find((x) => x.game === g)!;
                      const n = w.web[g] || 0;
                      const s = w.store[g] || 0;
                      const pl = w.played[g];
                      const hit = v.target > 0 && n >= v.target;
                      const showCheck = (pl != null && pl !== n) || (shown.store.ok && s !== n);
                      return (
                        <div key={g} className="ea-sum__game">
                        <p className={`ea-sum__row${v.target > 0 && !other ? (hit ? " is-hit" : w.inProgress ? "" : " is-miss") : ""}`}>
                          <GameMark game={g} />
                          <span className="ea-sum__n"><strong>{n}</strong>{v.target > 0 && <> / {v.target}</>}</span>
                          {v.target > 0 && !other && (hit ? <Check size={16} aria-label="ถึงเป้า" /> : w.inProgress ? null : <X size={16} aria-label="ไม่ถึงเป้า" />)}
                        </p>
                        {showCheck && (
                          <p className="ea-sum__check">
                            {pl != null && <span className={pl !== n ? "is-off" : ""}>มาเล่น {pl}</span>}
                            {shown.store.ok && <span className={s !== n ? "is-off" : ""}>ขายหน้าร้าน {s}</span>}
                          </p>
                        )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="ea-note">
            สัปดาห์ = จันทร์–อาทิตย์ · "ไม่อยู่ในระบบ" = มีชื่อในโต๊ะ pairing แต่ไม่มีชื่อจ่ายแล้วในเว็บ (กดวันนั้นเพื่อดูว่าใคร) · สัปดาห์ที่คร่อมเดือนนับให้เดือนที่มีวันพฤหัสของสัปดาห์นั้น · "+รอตรวจ" = สมัครแล้วแต่สลิปยังไม่ผ่าน ยังไม่นับ ·
            ผ่านเกณฑ์ = สัปดาห์ที่ถึงเป้าครบตามจำนวนที่ตั้งไว้ใน <Link href="/admin/team-targets">เป้าทีมและกองทุน</Link>
          </p>
        </>
      )}
    </section>
  );
}
