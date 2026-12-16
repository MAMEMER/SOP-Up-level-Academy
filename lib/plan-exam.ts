// โจทย์สอบสกิล "วางแผนสินค้าและตัวเลข" จากข้อมูลจริงของสาขา (แชมป์สั่ง 16 ธ.ค. 69).
// โจทย์ 1 ใบสั่งของ 10 รายการ · โจทย์ 2 นับของจริง 10 รายการเทียบระบบ. pure — server ดึง StoreHub แล้วส่งเข้ามา.

export type PxProduct = { id: string; name?: string; category?: string; unitPrice?: number; isParentProduct?: boolean };
export type PxInventory = { productId: string; quantityOnHand?: number | null };
export type PxTransaction = { transactionTime?: string; transactionType?: string; isCancelled?: boolean; items?: { productId?: string; quantity?: number }[] };

export type OrderItem = {
  id: string;
  name: string;
  price: number;
  /** ยอดขายรายสัปดาห์ เก่า → ใหม่ (4 สัปดาห์ล่าสุด) */
  weeks: number[];
  prev4: number;
  stock: number;
  avg: number;
  forecast: number;
  safety: number;
  order: number;
  notes: string[];
};
export type CountKind = "negative" | "zero-selling" | "slow" | "normal";
export type CountItem = { id: string; name: string; stock: number; sold4: number; sold8: number; kind: CountKind; hint: string };
export type PlanExam = { order: OrderItem[]; count: CountItem[] };

const WEEK = 7 * 24 * 3600 * 1000;
const EXCLUDE = new Set(["Event", "Other"]);
const price = (p: PxProduct) => Math.round((p.unitPrice || 0) * 1.07);

/** ยอดขายต่อสินค้า แยก 8 สัปดาห์ (index 0 = 7 วันล่าสุด) */
export function weeklySales(tx: PxTransaction[], now: number): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const t of tx) {
    if (t.isCancelled || (t.transactionType && t.transactionType !== "Sale")) continue;
    const at = Date.parse(t.transactionTime || "");
    if (!Number.isFinite(at) || at > now) continue;
    const w = Math.floor((now - at) / WEEK);
    if (w > 7) continue;
    for (const it of t.items || []) {
      if (!it.productId) continue;
      const row = out.get(it.productId) || [0, 0, 0, 0, 0, 0, 0, 0];
      row[w] += it.quantity || 0;
      out.set(it.productId, row);
    }
  }
  return out;
}

export function buildPlanExam(products: PxProduct[], inventory: PxInventory[], tx: PxTransaction[], now = Date.now()): PlanExam {
  const sales = weeklySales(tx, now);
  const stockOf = new Map(inventory.map((r) => [r.productId, typeof r.quantityOnHand === "number" ? r.quantityOnHand : null]));
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  const rows = products
    .filter((p) => p.id && !p.isParentProduct && !EXCLUDE.has(p.category || "") && stockOf.get(p.id) != null)
    .map((p) => {
      const w = sales.get(p.id) || [0, 0, 0, 0, 0, 0, 0, 0];
      return { p, stock: stockOf.get(p.id) as number, w, sold4: sum(w.slice(0, 4)), sold8: sum(w) };
    });

  const order: OrderItem[] = rows
    .filter((r) => price(r.p) > 0 && r.sold4 >= 3)
    .sort((a, b) => b.sold4 - a.sold4)
    .slice(0, 10)
    .map(({ p, stock, w, sold4 }) => {
      const weeks = w.slice(0, 4).reverse();
      const avg = sold4 / 4;
      const forecast = Math.ceil(avg * 4);
      const safety = Math.ceil(avg);
      const order = Math.max(0, forecast + safety - Math.max(stock, 0));
      const notes: string[] = [];
      if (stock <= 0) notes.push(`กับดัก: ระบบบอกเหลือ ${stock} แต่ยังขายได้ทุกสัปดาห์ แปลว่าของที่รับเข้าไม่ได้ลงระบบ ต้องนับของจริงก่อนสั่ง ถ้าสั่งตามระบบจะสั่งเกิน`);
      else if (stock >= forecast + safety) notes.push(`ของในระบบพอขายเกิน 5 สัปดาห์ ไม่ต้องสั่ง ถ้าสั่งจะกลายเป็นของค้าง`);
      const last = weeks[3];
      const before = (weeks[0] + weeks[1] + weeks[2]) / 3;
      if (last >= before * 1.5 && last >= before + 3) notes.push(`สัปดาห์ล่าสุดขายพุ่ง (${last}) ดูก่อนว่ามีอีเวนต์หรือเหตุพิเศษไหม`);
      return { id: p.id, name: (p.name || "").trim(), price: price(p), weeks, prev4: sum(w.slice(4)), stock, avg: Math.round(avg * 10) / 10, forecast, safety, order, notes };
    });

  const picked = new Set<string>();
  const count: CountItem[] = [];
  const add = (r: (typeof rows)[number], kind: CountKind, hint: string) => {
    if (picked.has(r.p.id) || count.length >= 10) return;
    picked.add(r.p.id);
    count.push({ id: r.p.id, name: (r.p.name || "").trim(), stock: r.stock, sold4: r.sold4, sold8: r.sold8, kind, hint });
  };
  // ตัวเลขในระบบเพี้ยน (ติดลบ หรือเหลือ 0 แต่ยังขายได้) — สูงสุด 4 รายการ
  rows
    .filter((r) => r.stock < 0 || (r.stock === 0 && r.sold4 > 0))
    .sort((a, b) => b.sold4 + Math.abs(b.stock) - (a.sold4 + Math.abs(a.stock)))
    .slice(0, 4)
    .forEach((r) =>
      add(r, r.stock < 0 ? "negative" : "zero-selling", r.stock < 0 ? "ติดลบ: ขายหรือแจกออกไปมากกว่าที่ลงรับเข้า เช่น ขายก่อนนำเข้าสต็อกในระบบ หรือแจกในงานแข่ง" : "ระบบบอก 0 แต่ยังขายได้: รับของเข้าแล้วไม่ได้ลงระบบ")
    );
  // ของค้าง มูลค่าสูง — 2 รายการ
  rows
    .filter((r) => r.stock > 0 && r.sold8 <= 1 && price(r.p) > 0)
    .sort((a, b) => b.stock * price(b.p) - a.stock * price(a.p))
    .slice(0, 2)
    .forEach((r) => add(r, "slow", `ของค้าง: ขายได้ ${r.sold8} ชิ้นใน 8 สัปดาห์ แต่มีอยู่ ${r.stock} ชิ้น (${(r.stock * price(r.p)).toLocaleString("th-TH")} บาท)`));
  // เติมด้วยของขายประจำ
  for (const o of order) {
    const r = rows.find((x) => x.p.id === o.id);
    if (r) add(r, "normal", "ของขายประจำ ตัวเลขควรตรงกับของจริง ถ้าไม่ตรง อาจคิดเงินผิดรายการ หรือของหาย");
  }
  return { order, count };
}

/* ---------------- บันทึกคำตอบไว้ให้คะแนนทีหลัง ---------------- */

export const PLAN_ANSWERS_COLLECTION = "sop_plan_exam_answers";

export type PlanAnswerRecord = {
  id: string;
  staffCode: string;
  branch: string;
  /** โจทย์ ณ ตอนสอบ (ตัวเลขเปลี่ยนทุกวัน — เก็บไว้เทียบกับเฉลยทีหลัง) */
  exam: PlanExam & { generatedAt: string };
  /** key `o:<productId>` / `c:<productId>` → คำตอบ */
  answers: Record<string, string>;
  by: string;
  createdAt: string;
  savedAt: string;
};

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** ตรวจโจทย์ + คำตอบที่ส่งมาจากหน้าแอดมิน ก่อนเก็บ */
export function sanitizePlanSubmission(raw: unknown): { exam: PlanExam & { generatedAt: string }; answers: Record<string, string> } | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as { exam?: { order?: unknown[]; count?: unknown[]; generatedAt?: unknown }; answers?: Record<string, unknown> };
  if (!src.exam || !Array.isArray(src.exam.order) || !Array.isArray(src.exam.count)) return null;
  const generatedAt = str(src.exam.generatedAt, 40);
  if (Number.isNaN(Date.parse(generatedAt))) return null;
  const order: OrderItem[] = src.exam.order.slice(0, 20).map((x) => {
    const o = (x || {}) as Record<string, unknown>;
    return {
      id: str(o.id, 60), name: str(o.name), price: num(o.price),
      weeks: Array.isArray(o.weeks) ? o.weeks.slice(0, 4).map(num) : [],
      prev4: num(o.prev4), stock: num(o.stock), avg: num(o.avg), forecast: num(o.forecast), safety: num(o.safety), order: num(o.order),
      notes: Array.isArray(o.notes) ? o.notes.slice(0, 5).map((n) => str(n, 400)) : []
    };
  });
  const kinds: CountKind[] = ["negative", "zero-selling", "slow", "normal"];
  const count: CountItem[] = src.exam.count.slice(0, 20).map((x) => {
    const c = (x || {}) as Record<string, unknown>;
    return { id: str(c.id, 60), name: str(c.name), stock: num(c.stock), sold4: num(c.sold4), sold8: num(c.sold8), kind: kinds.includes(c.kind as CountKind) ? (c.kind as CountKind) : "normal", hint: str(c.hint, 400) };
  });
  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries(src.answers || {}).slice(0, 60)) {
    if (/^[oc]:[\w-]{1,60}$/.test(k) && typeof v === "string" && v.trim()) answers[k] = v.slice(0, 1000);
  }
  return { exam: { order, count, generatedAt }, answers };
}
