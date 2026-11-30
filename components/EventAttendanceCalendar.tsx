"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import type { EventAttendanceReport } from "../lib/event-attendance-server.ts";
import { addDays, type DayEvent } from "../lib/event-attendance.ts";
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

const STATUS_TEXT = { passed: "ผ่านแล้ว", failed: "ไม่ผ่าน", open: "ยังไม่ผ่าน", no_target: "ยังไม่ตั้งเป้า" } as const;

export function EventAttendanceCalendar() {
  const [month, setMonth] = useState(bangkokMonth);
  const [report, setReport] = useState<EventAttendanceReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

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
  useEffect(() => { void load(month); }, [month, load]);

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
      <p className="ea-sub">นับคนที่จ่ายแล้วจากระบบสมัครหน้าเว็บ · ตัวเลขแดง "ร้าน" = บิล StoreHub ไม่ตรงกับเว็บ</p>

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
                    const mismatches = shown.store.ok ? GAMES.filter((g) => d <= shown.today && (store[g] || 0) !== (webByGame[g] || 0)) : [];
                    const empty = list.length === 0 && mismatches.length === 0;
                    return (
                      <div key={d} role="cell" className={`ea-day${d.slice(0, 7) !== month ? " is-out" : ""}${d === shown.today ? " is-today" : ""}${empty ? " is-empty" : ""}`}>
                        <p className="ea-day__date"><span className="ea-day__wd">{WEEKDAYS[days.indexOf(d)]}</span> {shortDate(d)}</p>
                        {list.map((e) => (
                          <p key={e.title} className="ea-event" title={e.title}>
                            <GameMark game={e.game} />
                            <span className="ea-event__name">{e.title}</span>
                            <strong>{e.paid}</strong>
                            {e.pending > 0 && <span className="ea-pending">+{e.pending} รอตรวจ</span>}
                          </p>
                        ))}
                        {mismatches.length > 0 && (
                          <p className="ea-mismatch" title="บิล StoreHub วันนี้ไม่ตรงกับคนจ่ายในเว็บ">
                            <span>ร้าน</span>
                            {mismatches.map((g) => <span key={g} className="ea-mismatch__chip"><GameMark game={g} />{store[g] || 0}</span>)}
                          </p>
                        )}
                      </div>
                    );
                  })}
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
                      const hit = v.target > 0 && n >= v.target;
                      return (
                        <p key={g} className={`ea-sum__row${v.target > 0 && !other ? (hit ? " is-hit" : w.inProgress ? "" : " is-miss") : ""}`}>
                          <GameMark game={g} />
                          <span className="ea-sum__n"><strong>{n}</strong>{v.target > 0 && <> / {v.target}</>}</span>
                          {v.target > 0 && !other && (hit ? <Check size={16} aria-label="ถึงเป้า" /> : w.inProgress ? null : <X size={16} aria-label="ไม่ถึงเป้า" />)}
                          {shown.store.ok && s !== n && <span className="ea-sum__store">ร้าน {s}</span>}
                        </p>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="ea-note">
            สัปดาห์ = จันทร์–อาทิตย์ · สัปดาห์ที่คร่อมเดือนนับให้เดือนที่มีวันพฤหัสของสัปดาห์นั้น · "+รอตรวจ" = สมัครแล้วแต่สลิปยังไม่ผ่าน ยังไม่นับ ·
            ผ่านเกณฑ์ = สัปดาห์ที่ถึงเป้าครบตามจำนวนที่ตั้งไว้ใน <Link href="/admin/team-targets">เป้าทีมและกองทุน</Link>
          </p>
        </>
      )}
    </section>
  );
}
