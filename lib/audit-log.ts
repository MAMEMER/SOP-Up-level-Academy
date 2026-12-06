// Admin audit log — "แอดมินคนไหนกดอะไร" (Champ 6 Dec 2026: ตรวจทุจริต + ดู error).
//
// Rows live in Firestore `admin_logs` (project up-level-guild). Two writers:
//   • uplevelguild.com APIs (landing api/_lib/audit.js) — endpoint/verb/status/ok/target/request/page
//   • guild app (guild src/lib/server/audit.ts) — action (SCREAMING_SNAKE)/admin/details/meta
// Alerts (landing api/admin-audit-watch.js, every 10 min) live in `admin_audit_alerts`.
// Pure helpers here so they are testable; Firestore access is in audit-log-server.ts.

import { sopUsers } from "./sop-users.ts";

export type AuditRow = {
  id: string;
  at: number;
  admin: string;
  who: string;
  source: "web" | "guild";
  action: string;
  label: string;
  verb: string;
  ok: boolean;
  status: number | null;
  error: string;
  target: string;
  details: string;
  page: string;
  request: string;
  ip: string;
};

export type AuditAlert = {
  id: string;
  at: number;
  severity: "fraud" | "error";
  title: string;
  lines: string[];
  who: string;
  seen: boolean;
  seenBy: string;
};

const EXTRA_NAMES: Record<string, string> = {
  "chawanut.cha@gmail.com": "แชมป์",
  "champ.championest@gmail.com": "แชมป์",
  "namenrw@gmail.com": "เนม",
  "uplevel.ad@gmail.com": "บัญชีกลาง (uplevel.ad)"
};

/** email → ชื่อเล่นที่ทีมรู้จัก (ไม่รู้จัก = ส่วนหน้า @) */
export function displayName(email: string | null | undefined): string {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return "ไม่ระบุตัวตน";
  if (EXTRA_NAMES[e]) return EXTRA_NAMES[e];
  const u = sopUsers.find((x) => x.email.toLowerCase() === e);
  return u ? u.name : e.split("@")[0];
}

// ชื่อหน้า/ระบบ ภาษาคน — คีย์ = endpoint ของ uplevelguild.com
const ENDPOINT_LABELS: Record<string, string> = {
  "ma7-stack": "Stack ซองจากยิม",
  "ma7-admin": "พรี MA7 (แอดมิน)",
  "ma7-manual-confirm": "พรี MA7 · ยืนยันสลิปเอง",
  "ma6-admin": "พรี MA6 (แอดมิน)",
  "ma6-manual-confirm": "พรี MA6 · ยืนยันสลิปเอง",
  "set14-admin": "Lorcana Set 14 (แอดมิน)",
  "set14-manual-confirm": "Lorcana Set 14 · ยืนยันสลิปเอง",
  "set15-admin": "Lorcana Set 15 (แอดมิน)",
  "set15-manual-confirm": "Lorcana Set 15 · ยืนยันสลิปเอง",
  "lorcana13-admin": "Lorcana 13 (แอดมิน)",
  "lorcana13-manual-confirm": "Lorcana 13 · ยืนยันสลิปเอง",
  "lorcana13-credit-close": "Lorcana 13 · ปิดเครดิต",
  "prerelease-admin": "Pre-release (แอดมิน)",
  "prerelease-manual-confirm": "Pre-release · ยืนยันสลิปเอง",
  "bundle-admin": "พรี Bundle (แอดมิน)",
  "bundle-manual-confirm": "พรี Bundle · ยืนยันสลิปเอง",
  "packrush-manual-confirm": "Pack Rush · ยืนยันสลิปเอง",
  "money-in": "เงินเข้า",
  "satang": "จับคู่ยอดสตางค์",
  "pos-transaction": "POS หน้างาน",
  "pos-transactions": "POS หน้างาน",
  "event-pos": "POS งานแข่ง",
  "pairing-desk": "โต๊ะรับสมัครหน้างาน",
  "pairing-move-signup": "ย้ายผู้สมัครข้ามบอร์ด",
  "pairing-sync-roster": "ซิงก์รายชื่อบอร์ด",
  "score-admin": "ผลแข่ง (แอดมิน)",
  "score-pair": "จับคู่แข่ง",
  "score-archive": "เก็บผลแข่ง",
  "events-admin": "ตารางกิจกรรม",
  "event-signups": "รายชื่อสมัครงานแข่ง",
  "news-admin": "ข่าว",
  "quest-admin": "เควส",
  "road": "Road to …",
  "road-signup": "Road to … สมัคร",
  "trade-admin": "Trade Night",
  "playmat-admin": "เพลย์แมท",
  "stock-count": "นับสต็อก",
  "staff-rate-admin": "เรตพนักงาน",
  "order-address": "ที่อยู่จัดส่ง",
  "order-shipped": "แจ้งส่งของ",
  "shield-review-approve": "อนุมัติ Shield",
  "judge-board": "บอร์ดกรรมการ",
  "go": "Grand Opening",
  "shop-admin": "ร้านค้าออนไลน์",
  "admin-orders": "ออเดอร์ร้านค้า",
  "admin": "หน้าแอดมิน",
  "site-directory": "สารบัญเว็บ"
};

const VERB_LABELS: Record<string, string> = {
  add: "เพิ่ม", stack: "เพิ่ม stack", manual: "เพิ่มเอง", unstack: "ลบ", delete: "ลบ", remove: "ลบ",
  adjust: "แก้จำนวน", set: "แก้จำนวน", receive: "มอบของ", kind: "เปลี่ยนชนิดซอง", lookup: "ค้นเบอร์",
  confirm: "ยืนยัน", approve: "อนุมัติ", reject: "ปฏิเสธ", cancel: "ยกเลิก", refund: "คืนเงิน",
  price: "แก้ราคา", listed: "ขึ้น/ซ่อนสินค้า", tiles: "เปิด/ปิดไทล์", update: "แก้ไข", save: "บันทึก",
  post: "บันทึก", patch: "แก้ไข", put: "บันทึก"
};

// งานในเว็บกิลด์ (guild src/lib/server/audit.ts) — คีย์ตัวพิมพ์เล็ก
const GUILD_LABELS: Record<string, string> = {
  bulk_credit_activity: "ให้ EXP กิจกรรม (ทีละหลายคน)",
  approve_activity_claim: "อนุมัติเคลมกิจกรรม",
  reject_activity_claim: "ปฏิเสธเคลมกิจกรรม",
  complete_rank_draw: "จับรางวัลแรงก์",
  cancel_rank_draw: "ยกเลิกจับรางวัลแรงก์",
  approve_claim: "อนุมัติเคลม",
  reject_claim_deleted: "ปฏิเสธ/ลบเคลม",
  add_exp: "เพิ่ม EXP",
  deduct_exp: "หัก EXP",
  quick_exp: "บวก EXP ด่วน",
  undo_grant: "ยกเลิกการให้ EXP",
  admin_scan_credit: "สแกนเช็คอินให้แต้ม",
  roster_credit: "ให้แต้มตามรายชื่อ",
  approve_member: "อนุมัติสมาชิก",
  approve_premium_upgrade: "อนุมัติอัปเกรดสมาชิก",
  revoke_membership: "ถอนสมาชิก",
  restore_membership: "คืนสถานะสมาชิก",
  edit_member: "แก้ข้อมูลสมาชิก",
  approve_prerelease: "อนุมัติ pre-release",
  create_activity: "สร้างกิจกรรม",
  shop_fulfill: "ร้านค้า · ส่งของแล้ว",
  shirt_update: "แก้ข้อมูลเสื้อ",
  finance_update_txn: "การเงิน · แก้รายการ",
  finance_pull_storehub_stock: "การเงิน · ดึงสต็อก StoreHub",
  finance_save_event: "การเงิน · บันทึกงาน",
  finance_delete_event: "การเงิน · ลบงาน",
  finance_save_event_cost_settings: "การเงิน · ตั้งค่าต้นทุนงาน",
  save_draw_prizes: "แก้ของรางวัลจับฉลาก",
  rebirth_manual: "Rebirth (มือ)",
  rank_recompute: "คำนวณแรงก์ใหม่",
  resolve_failed_signup: "แก้สมัครที่ค้าง",
  reopen_failed_signup: "เปิดสมัครที่ค้างใหม่",
  seed_vouchers: "สร้างคูปอง",
  approve_topup: "อนุมัติเติมเหรียญ"
};

export function guildLabel(action: string): string {
  return GUILD_LABELS[action.toLowerCase()] || action;
}

export function actionLabel(endpoint: string, verb: string, rawAction: string): string {
  const ep = ENDPOINT_LABELS[endpoint];
  if (ep) {
    const v = VERB_LABELS[verb] || verb;
    return v ? `${ep} · ${v}` : ep;
  }
  return rawAction || endpoint || "?";
}

function toMs(v: unknown): number {
  if (typeof v === "number") return v;
  const t = v as { toMillis?: () => number; _seconds?: number; seconds?: number } | null;
  if (t && typeof t.toMillis === "function") return t.toMillis();
  if (t && typeof t._seconds === "number") return t._seconds * 1000;
  if (t && typeof t.seconds === "number") return t.seconds * 1000;
  return 0;
}

function short(v: unknown, max = 160): string {
  if (v == null) return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) + "…" : s;
}

function targetText(t: unknown): string {
  if (!t || typeof t !== "object") return "";
  return Object.entries(t as Record<string, unknown>)
    .map(([k, v]) => `${k} ${String(v)}`)
    .join(" · ")
    .slice(0, 160);
}

/** Firestore doc (either writer's shape) → one row for the page */
export function normalizeRow(id: string, v: Record<string, unknown>): AuditRow {
  const fromWeb = typeof v.endpoint === "string" || v.source === "uplevelguild.com";
  const admin = String(v.admin || "");
  const endpoint = String(v.endpoint || "");
  const verb = String(v.verb || "");
  const action = String(v.action || "");
  const status = typeof v.status === "number" ? v.status : null;
  const meta = v.meta as Record<string, unknown> | null | undefined;
  return {
    id,
    at: toMs(v.at) || toMs(v.timestamp),
    admin,
    who: displayName(admin),
    source: fromWeb ? "web" : "guild",
    action,
    label: fromWeb ? actionLabel(endpoint, verb, action) : guildLabel(action),
    verb,
    ok: v.ok !== false && !(status !== null && status >= 400),
    status,
    error: String(v.error || ""),
    target: fromWeb ? targetText(v.target) : String(v.targetUid || ""),
    details: String(v.details || ""),
    page: String(v.page || ""),
    request: fromWeb ? short(v.request, 600) : short(meta, 600),
    ip: String(v.ip || "")
  };
}

export function normalizeAlert(id: string, v: Record<string, unknown>): AuditAlert {
  return {
    id,
    at: toMs(v.at) || toMs(v.createdAt),
    severity: v.severity === "error" ? "error" : "fraud",
    title: String(v.title || ""),
    lines: Array.isArray(v.lines) ? v.lines.map((x) => String(x)).filter(Boolean) : [],
    who: displayName(String(v.who || "")),
    seen: v.seen === true,
    seenBy: String(v.seenBy || "")
  };
}

export type AuditFilter = { who?: string; only?: "fail" | "all"; q?: string };

export function filterRows(rows: AuditRow[], f: AuditFilter): AuditRow[] {
  const q = (f.q || "").trim().toLowerCase();
  return rows.filter((r) =>
    (!f.who || r.admin === f.who) &&
    (f.only !== "fail" || !r.ok) &&
    (!q || [r.who, r.admin, r.label, r.target, r.details, r.error, r.page].join(" ").toLowerCase().includes(q))
  );
}

/** คนที่มีรายการในช่วงนี้ เรียงตามจำนวนมาก→น้อย (ใช้ทำปุ่มกรองรายคน) */
export function peopleIn(rows: AuditRow[]): { admin: string; who: string; count: number; fails: number }[] {
  const m = new Map<string, { admin: string; who: string; count: number; fails: number }>();
  for (const r of rows) {
    if (!r.admin) continue;
    const p = m.get(r.admin) || { admin: r.admin, who: r.who, count: 0, fails: 0 };
    p.count++;
    if (!r.ok) p.fails++;
    m.set(r.admin, p);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}
