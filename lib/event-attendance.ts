// ปฏิทินคนเข้ากิจกรรม (/admin/event-attendance) — logic ล้วน ไม่แตะ network.
// นับจาก "ระบบสมัครหน้าเว็บ" เป็นหลัก (คนที่จ่ายแล้ว, เบอร์ซ้ำในงานเดียวกันนับครั้งเดียว)
// ส่วน StoreHub แสดงคู่กันไว้เทียบว่าตรงกันไหม — ไม่ใช้ตัดสินผ่าน/ไม่ผ่าน.
import { GAMES, gameFor, weekKey, type Game, type Product, type Transaction } from "./team-targets.ts";

export type SignupRow = { source: string; eventName: string; eventDate: string; phone: string; name: string; paid: boolean; fullName?: string; status?: string; slipUrl?: string; ref?: string };
/** รายชื่อคนในวันนั้น (หน้าเจ้าของ) — เบอร์โชว์แค่ 4 ตัวท้าย */
export type RosterPerson = { title: string; game: Game; name: string; fullName: string; phoneTail: string; paid: boolean; status: string; slipUrl: string; ref: string };
/** หนึ่งงานในหนึ่งวัน เช่น Gym Battle 22 พ.ย. */
export type DayEvent = { date: string; game: Game; title: string; paid: number; pending: number };
export type DayStore = Partial<Record<Game, number>>;
export type WeekSummary = {
  monday: string;
  /** เดือนที่สัปดาห์นี้ถูกนับ = เดือนของวันพฤหัส (สัปดาห์คร่อมเดือนไม่ถูกตัดครึ่ง) */
  month: string;
  web: Partial<Record<Game, number>>;
  store: Partial<Record<Game, number>>;
  /** สัปดาห์ที่ยังไม่จบ (มีวันในอนาคต) */
  inProgress: boolean;
  future: boolean;
};
export type GameVerdict = {
  game: Game;
  target: number;
  weeksCounted: number;
  weeksPassed: number;
  passWeeks: number;
  total: number;
  average: number;
  /** passed = ผ่านแล้วแน่นอน · failed = เหลือสัปดาห์ไม่พอแล้ว · open = ยังลุ้นได้ */
  status: "passed" | "failed" | "open" | "no_target";
};

const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** วันที่จากชีต: ISO หรือข้อความไทย "วันเสาร์ที่ 2 พฤษภาคม 2569". อ่านไม่ได้ = "" (ไม่เดาเป็นวันนี้) */
export function toIsoDate(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/(\d{1,2})\s+([฀-๿]+)\s+(\d{4})/);
  if (m) {
    const month = TH_MONTHS.indexOf(m[2]);
    if (month >= 0) {
      let year = Number(m[3]);
      if (year > 2400) year -= 543;
      return `${year}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    }
  }
  return "";
}

/** สถานะจ่ายในแต่ละชีตสะกดไม่เหมือนกัน — "pending"/"review"/"รอตรวจ" = ยังไม่นับ */
export function isPaidStatus(value: unknown): boolean {
  const s = String(value ?? "").toLowerCase();
  if (!s) return false;
  return /paid|verified|ชำระ|จ่าย|สำเร็จ|ok|true/.test(s) && !/unpaid|ยังไม่|รอ/.test(s);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** ช่วงวันของปฏิทินเดือนนั้น: จันทร์แรกที่คาบเดือน → อาทิตย์สุดท้าย */
export function calendarRange(month: string): { from: string; to: string; mondays: string[] } {
  const [y, m] = month.split("-").map(Number);
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const from = weekKey(`${month}-01`);
  const to = addDays(weekKey(last), 6);
  const mondays: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 7)) mondays.push(d);
  return { from, to, mondays };
}

/** สัปดาห์นี้นับเข้าเดือนไหน = เดือนของวันพฤหัส */
export const weekMonth = (monday: string) => addDays(monday, 3).slice(0, 7);

/** สัปดาห์ที่ "นับให้เดือนนี้" (ใช้คิดเฉลี่ยและผ่านเกณฑ์) */
export function evaluationWeeks(month: string): string[] {
  const { from } = calendarRange(month);
  const out: string[] = [];
  for (let d = addDays(from, -7); d <= addDays(from, 42); d = addDays(d, 7)) if (weekMonth(d) === month) out.push(d);
  return out;
}

export function gameForSignup(source: string, eventName: string): Game | "other" {
  if (source === "gym" || source === "tactic") return "pokemon";
  if (source === "lorcana") return "lorcana";
  if (source === "riftbound") return "riftbound";
  return gameFor(eventName);
}

/** คำอธิบายสถานะจากชีต เป็นภาษาคน */
export function statusLabel(paid: boolean, raw: string): string {
  const s = raw.trim();
  if (paid) return "จ่ายแล้ว";
  if (/^pending$/i.test(s) || !s) return "รอตรวจสลิป";
  if (/^review$/i.test(s)) return "รอแอดมินตรวจ";
  return s.replace(/^[^\p{L}\p{N}]+/u, "");
}

/** รายชื่อของวันเดียว แยกงาน · คนซ้ำ (เบอร์เดียวกัน) เหลือแถวเดียว จ่ายแล้วชนะ */
export function dayRoster(rows: SignupRow[], date: string): RosterPerson[] {
  const people = new Map<string, RosterPerson>();
  for (const row of rows) {
    if (row.eventDate !== date) continue;
    const game = gameForSignup(row.source, row.eventName);
    if (game === "other") continue;
    const title = row.eventName.trim() || row.source;
    const digits = row.phone.replace(/\D/g, "");
    const who = digits.slice(-9) || `name:${row.name.trim().toLowerCase()}`;
    const key = `${title}|${who}`;
    const prev = people.get(key);
    if (prev?.paid && !row.paid) continue;
    people.set(key, {
      title,
      game,
      name: row.name.trim() || row.fullName?.trim() || "ไม่ระบุชื่อ",
      fullName: row.fullName?.trim() && row.fullName.trim() !== row.name.trim() ? row.fullName.trim() : "",
      phoneTail: digits.slice(-4),
      paid: row.paid,
      status: statusLabel(row.paid, row.status || ""),
      slipUrl: /^https:\/\//.test(row.slipUrl || "") ? row.slipUrl! : "",
      ref: row.ref || ""
    });
  }
  return [...people.values()].sort((a, b) => GAMES.indexOf(a.game) - GAMES.indexOf(b.game) || a.title.localeCompare(b.title) || Number(b.paid) - Number(a.paid) || a.name.localeCompare(b.name, "th"));
}

/** รวมคนสมัครเป็นรายงานต่อวัน. เบอร์เดียวกันในงานเดียวกันวันเดียวกัน = 1 คน (จ่ายแล้วชนะรอตรวจ) */
export function groupSignups(rows: SignupRow[], from: string, to: string): DayEvent[] {
  const people = new Map<string, { date: string; game: Game; title: string; paid: boolean }>();
  for (const row of rows) {
    if (!row.eventDate || row.eventDate < from || row.eventDate > to) continue;
    const game = gameForSignup(row.source, row.eventName);
    if (game === "other") continue;
    const title = row.eventName.trim() || row.source;
    const who = row.phone.replace(/\D/g, "").slice(-9) || `name:${row.name.trim().toLowerCase()}`;
    const key = `${row.eventDate}|${title}|${who}`;
    const prev = people.get(key);
    people.set(key, { date: row.eventDate, game, title, paid: Boolean(prev?.paid || row.paid) });
  }
  const events = new Map<string, DayEvent>();
  for (const p of people.values()) {
    const key = `${p.date}|${p.title}`;
    const e = events.get(key) || { date: p.date, game: p.game, title: p.title, paid: 0, pending: 0 };
    if (p.paid) e.paid++; else e.pending++;
    events.set(key, e);
  }
  return [...events.values()].sort((a, b) => a.date.localeCompare(b.date) || GAMES.indexOf(a.game) - GAMES.indexOf(b.game) || a.title.localeCompare(b.title));
}

const STORE_BRANCHES = new Set(["6a268170c008ab000760e21a", "6aaa02f0a568500007542756"]);

/** บิล StoreHub หมวด Event ต่อวันต่อเกม — สูตรเดียวกับ calculateActuals เดิม */
export function storeEventsByDay(transactions: Transaction[], products: Product[], from: string, to: string): Record<string, DayStore> {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const out: Record<string, DayStore> = {};
  for (const tx of transactions) {
    const ms = Date.parse(tx.transactionTime || "");
    if (!STORE_BRANCHES.has(tx.storeId || "") || tx.isCancelled || String(tx.status || "").toLowerCase() === "cancelled" || !Number.isFinite(ms)) continue;
    const date = new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
    if (date < from || date > to) continue;
    const sign = tx.transactionType === "Return" ? -1 : 1;
    for (const item of tx.items || []) {
      const p = productMap.get(item.productId);
      const name = item.name || p?.name || "";
      if ((p?.category || "").trim().toLowerCase() !== "event" && !/pre\s*release/i.test(name)) continue;
      const game = gameFor(name);
      if (game === "other") continue;
      const day = (out[date] ||= {});
      day[game] = (day[game] || 0) + sign * (Number(item.quantity) || 0);
    }
  }
  return out;
}

export function summarizeWeeks(mondays: string[], events: DayEvent[], store: Record<string, DayStore>, today: string): WeekSummary[] {
  return mondays.map((monday) => {
    const sunday = addDays(monday, 6);
    const web: WeekSummary["web"] = {};
    const storeSum: WeekSummary["store"] = {};
    for (const e of events) if (e.date >= monday && e.date <= sunday) web[e.game] = (web[e.game] || 0) + e.paid;
    for (let d = monday; d <= sunday; d = addDays(d, 1))
      for (const [g, n] of Object.entries(store[d] || {})) storeSum[g as Game] = (storeSum[g as Game] || 0) + (n || 0);
    return { monday, month: weekMonth(monday), web, store: storeSum, inProgress: monday <= today && today < sunday, future: monday > today };
  });
}

/**
 * ผ่านเกณฑ์ไหม (นับจากเว็บ): สัปดาห์ที่จบแล้วถึงเป้า = ผ่าน 1 สัปดาห์. สัปดาห์ที่ยังไม่จบ
 * ถ้าถึงเป้าแล้วก็นับผ่านได้เลย (ยอดไม่ลดลง). เฉลี่ย = รวม ÷ จำนวนสัปดาห์ที่จบแล้ว
 * (สัปดาห์ที่กำลังนับยังไม่เข้าเฉลี่ย จะได้ไม่ดึงค่าเฉลี่ยลงกลางสัปดาห์).
 */
export function verdicts(month: string, weeks: WeekSummary[], targets: Partial<Record<Game, number>>, passWeeks: number): GameVerdict[] {
  const mine = weeks.filter((w) => w.month === month);
  return GAMES.map((game) => {
    const target = Number(targets[game]) || 0;
    const done = mine.filter((w) => !w.future && !w.inProgress);
    const total = mine.reduce((n, w) => n + (w.web[game] || 0), 0);
    const doneTotal = done.reduce((n, w) => n + (w.web[game] || 0), 0);
    const weeksPassed = target > 0 ? mine.filter((w) => !w.future && (w.web[game] || 0) >= target).length : 0;
    const remaining = mine.filter((w) => w.future || (w.inProgress && (w.web[game] || 0) < target)).length;
    const average = done.length ? Math.round((doneTotal / done.length) * 10) / 10 : 0;
    let status: GameVerdict["status"] = "no_target";
    if (target > 0) status = weeksPassed >= passWeeks ? "passed" : weeksPassed + remaining < passWeeks ? "failed" : "open";
    return { game, target, weeksCounted: done.length, weeksPassed, passWeeks, total, average, status };
  });
}
