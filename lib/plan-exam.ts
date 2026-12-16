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
