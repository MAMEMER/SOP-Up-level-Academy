import "server-only";
import { adminDb } from "./firebase-admin.ts";
import { hasStoreHubCreds } from "./storehub-api.ts";
import { loadStoreHubEventData } from "./team-targets-server.ts";
import type { Game } from "./team-targets.ts";
import {
  calendarRange,
  dayRoster,
  deskRows,
  playedByDay,
  type DeskPay,
  type PairingBoard,
  type DayStore,
  groupSignups,
  isPaidStatus,
  storeEventsByDay,
  summarizeWeeks,
  toIsoDate,
  verdicts,
  type SignupRow
} from "./event-attendance.ts";

// แหล่งคนสมัคร = ชีต Apps Script ของหน้าสมัครแต่ละงาน (ชุดเดียวกับ uplevelguild.com/api/event-signups).
// URL + key เก็บใน Vercel env `EVENT_SIGNUP_SOURCES` (JSON array) ห้ามใส่ในโค้ด:
//   [{"id":"gym","url":"https://script.google.com/.../exec","key":"…"}, …,
//    {"id":"lorcana","url":"https://script.google.com/.../exec","kind":"grouped"}]
// kind "slip" (ค่าเริ่มต้น) = ?op=slipRoster&key=  ·  kind "grouped" = ?type=json (ชีต Lorcana)
type SourceConfig = { id: string; url: string; key?: string; kind?: "slip" | "grouped" };
export type SourceStatus = { id: string; ok: boolean; rows: number; message?: string };

function sourceConfigs(): SourceConfig[] {
  try {
    const parsed = JSON.parse(process.env.EVENT_SIGNUP_SOURCES || "[]");
    return Array.isArray(parsed) ? parsed.filter((s) => s && typeof s.id === "string" && typeof s.url === "string") : [];
  } catch {
    return [];
  }
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  // สคริปต์ที่หลับอยู่มักตอบหน้า HTML ครั้งแรก → ลองซ้ำอีกรอบ
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    try { return JSON.parse(text); } catch { /* retry */ }
  }
  throw new Error("ชีตตอบกลับไม่ใช่ข้อมูล (สคริปต์อาจยังไม่ตื่น)");
}

type RawRow = Record<string, unknown>;
const str = (v: unknown) => String(v ?? "").trim();

async function readSource(src: SourceConfig): Promise<SignupRow[]> {
  const sep = src.url.includes("?") ? "&" : "?";
  if (src.kind === "grouped") {
    const data = (await fetchJson(`${src.url}${sep}type=json&_=${Date.now()}`, 30000)) as { groupedData?: Record<string, RawRow[]> };
    const rows: SignupRow[] = [];
    for (const [label, list] of Object.entries(data.groupedData || {})) {
      const date = toIsoDate(label);
      for (const r of Array.isArray(list) ? list : [])
        rows.push({
          source: src.id,
          eventName: str(r.eventType) ? `Lorcana ${str(r.eventType)}` : "Lorcana",
          eventDate: date,
          phone: str(r.phone),
          name: str(r.nickname || r.name),
          fullName: str(r.name),
          status: str(r.status),
          paid: r.paid === true || isPaidStatus(r.status)
        });
    }
    return rows;
  }
  const data = (await fetchJson(`${src.url}${sep}op=slipRoster&key=${encodeURIComponent(src.key || "")}&_=${Date.now()}`, 30000)) as { rows?: RawRow[]; roster?: RawRow[] } | RawRow[];
  const list = Array.isArray(data) ? data : data.rows || data.roster || [];
  return list.map((r) => ({
    source: src.id,
    eventName: str(r.eventName),
    eventDate: toIsoDate(r.eventDate),
    phone: str(r.phone),
    name: str(r.nickname || r.name),
    fullName: str(r.name),
    status: str(r.paymentStatus || r.status),
    slipUrl: str(r.slipUrl),
    // ใช้ตอนกด "จ่ายแล้ว" — ต้องส่งวันที่/เบอร์แบบที่ชีตเก็บไว้กลับไปตรงๆ
    ref: JSON.stringify([src.id, str(r.eventDate), str(r.phone)]),
    paid: isPaidStatus(r.paymentStatus || r.status)
  }));
}

let webCache: { at: number; rows: SignupRow[]; sources: SourceStatus[] } | undefined;
async function webSignups(): Promise<{ rows: SignupRow[]; sources: SourceStatus[] }> {
  if (webCache && Date.now() - webCache.at < 5 * 60000) return webCache;
  const configs = sourceConfigs();
  const results = await Promise.all(configs.map(async (src) => {
    try {
      const rows = await readSource(src);
      return { rows, status: { id: src.id, ok: true, rows: rows.length } };
    } catch (error) {
      return { rows: [] as SignupRow[], status: { id: src.id, ok: false, rows: 0, message: error instanceof Error ? error.message : String(error) } };
    }
  }));
  const value = { rows: results.flatMap((r) => r.rows), sources: results.map((r) => r.status) };
  // เก็บ cache เฉพาะรอบที่ทุกชีตตอบ — สคริปต์หลับตัวเดียวต้องไม่ทำให้ตัวเลขหายไป 5 นาที
  if (value.sources.length && value.sources.every((s) => s.ok)) webCache = { at: Date.now(), ...value };
  return value;
}

// ---------- โต๊ะ pairing + เงินรับหน้าโต๊ะ (Firestore โปรเจกต์เดียวกัน) ----------
async function pairingData(from: string, to: string): Promise<{ ok: boolean; boards: PairingBoard[]; desk: DeskPay[]; message?: string }> {
  try {
    const db = adminDb();
    const [boardSnap, deskSnap, tagSnap] = await Promise.all([
      db.collection("pairing-live").where("eventDate", ">=", from).where("eventDate", "<=", to).select("name", "eventDate", "full.players").get(),
      db.collection("pairing_desk_pay").get(),
      db.collection("satang_tags").where("refType", "==", "desk").where("status", "==", "paid").get()
    ]);
    const boards: PairingBoard[] = boardSnap.docs.map((d) => {
      const x = d.data() as { name?: string; eventDate?: string; full?: { players?: Array<{ name?: string; phone?: string; isDropped?: boolean }> } };
      const players = Array.isArray(x.full?.players) ? x.full!.players! : [];
      return { id: d.id, name: String(x.name || ""), date: String(x.eventDate || ""), players: players.map((p) => ({ name: String(p?.name || ""), phone: String(p?.phone || "") })) };
    });
    const inRange = (board: string) => { const m = board.match(/(\d{4}-\d{2}-\d{2})/); return Boolean(m && m[1] >= from && m[1] <= to); };
    const desk: DeskPay[] = [];
    for (const d of deskSnap.docs) {
      const x = d.data() as { board?: string; phone?: string; on?: boolean; method?: string; eventDate?: string };
      // on:false = แอดมินกดยกเลิกการรับเงินแล้ว
      if (x.on === false || !x.board || !x.phone) continue;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(x.eventDate || "")) ? String(x.eventDate) : "";
      if (date ? date < from || date > to : !inRange(x.board)) continue;
      const method = x.method === "staff-free" || x.method === "checked" ? x.method : "cash";
      desk.push({ board: x.board, phone: String(x.phone), method, date: date || undefined });
    }
    for (const d of tagSnap.docs) {
      const [board, phone] = String((d.data() as { refId?: string }).refId || "").split("|");
      if (board && phone && inRange(board)) desk.push({ board, phone, method: "qr" });
    }
    return { ok: true, boards, desk };
  } catch (e) {
    return { ok: false, boards: [], desk: [], message: e instanceof Error ? e.message : String(e) };
  }
}

export async function loadEventAttendance(month: string, today: string) {
  const { from, to, mondays } = calendarRange(month);
  type StoreResult = { ok: boolean; byDay: Record<string, DayStore>; message?: string };
  const [web, targetDoc, store, pairing] = await Promise.all([
    webSignups(),
    adminDb().collection("sop_team_targets").doc(month).get(),
    hasStoreHubCreds()
      ? loadStoreHubEventData(from, to).then((d): StoreResult => ({ ok: true, byDay: storeEventsByDay(d.transactions, d.products, from, to) })).catch((e: unknown): StoreResult => ({ ok: false, byDay: {}, message: e instanceof Error ? e.message : String(e) }))
      : Promise.resolve<StoreResult>({ ok: false, byDay: {}, message: "ยังไม่ได้ตั้งค่า StoreHub" }),
    pairingData(from, to)
  ]);
  const rows = [...web.rows, ...deskRows(pairing.desk, pairing.boards)];
  const events = groupSignups(rows, from, to);
  const playedDays = playedByDay(pairing.boards, rows, from, to);
  const weeks = summarizeWeeks(mondays, events, store.byDay, today, playedDays);
  const t = targetDoc.exists ? (targetDoc.data() as { eventTargets?: Partial<Record<Game, number>>; passWeeks?: number }) : null;
  const passWeeks = Number(t?.passWeeks) || 3;
  return {
    month,
    from,
    to,
    today,
    events,
    storeByDay: store.byDay,
    playedByDay: playedDays,
    pairing: { ok: pairing.ok, message: pairing.message },
    weeks,
    hasTargets: Boolean(t?.eventTargets),
    verdicts: verdicts(month, weeks, t?.eventTargets || {}, passWeeks),
    sources: web.sources,
    store: { ok: store.ok, message: store.message }
  };
}

export type EventAttendanceReport = Awaited<ReturnType<typeof loadEventAttendance>>;

export async function loadDayRoster(date: string) {
  const [web, pairing] = await Promise.all([webSignups(), pairingData(date, date)]);
  const rows = [...web.rows, ...deskRows(pairing.desk, pairing.boards)];
  return { date, people: dayRoster(rows, date, pairing.boards), sources: web.sources };
}

/** กด "จ่ายแล้ว" แทนแอดมิน — คำสั่งเดียวกับหน้า uplevelguild.com/gbl-admin (action admin-mark-paid) */
export async function markSignupPaid(ref: string, by: string): Promise<void> {
  let parsed: unknown;
  try { parsed = JSON.parse(ref); } catch { throw new Error("bad_ref"); }
  if (!Array.isArray(parsed) || parsed.length !== 3 || !parsed.every((x) => typeof x === "string")) throw new Error("bad_ref");
  const [id, eventDate, phone] = parsed as string[];
  const src = sourceConfigs().find((s) => s.id === id && (s.kind || "slip") === "slip");
  if (!src || !eventDate || !phone) throw new Error("ชีตนี้กดจ่ายจากหน้านี้ไม่ได้");
  const res = await fetch(src.url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    body: JSON.stringify({ action: "admin-mark-paid", key: src.key, eventDate, phone, by }),
    signal: AbortSignal.timeout(30000)
  });
  const text = await res.text();
  let data: { ok?: boolean; error?: string } = {};
  try { data = JSON.parse(text); } catch { throw new Error("ชีตตอบกลับไม่ใช่ข้อมูล ลองอีกครั้ง"); }
  if (!data.ok) throw new Error(data.error || "บันทึกไม่สำเร็จ");
  webCache = undefined;
}
