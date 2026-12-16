import "server-only";
import { storeHubGet } from "./storehub-api.ts";
import { buildPlanExam, type PlanExam, type PxInventory, type PxProduct, type PxTransaction } from "./plan-exam.ts";

const WEEK = 7 * 24 * 3600 * 1000;
let productCache: { at: number; rows: PxProduct[] } | null = null;

export type PlanData = { products: PxProduct[]; inventory: PxInventory[]; tx: PxTransaction[]; now: number };

/** ดึงสินค้า สต็อกของสาขา และยอดขาย 8 สัปดาห์จาก StoreHub (ทีละคำขอ — StoreHub จำกัด 3 ครั้ง/วินาที) */
export async function fetchPlanData(storeId: string): Promise<PlanData> {
  if (!productCache || Date.now() - productCache.at > 10 * 60 * 1000) {
    productCache = { at: Date.now(), rows: await storeHubGet<PxProduct[]>("/products") };
  }
  const inventory = await storeHubGet<PxInventory[]>(`/inventory/${storeId}`);
  const now = Date.now();
  const tx: PxTransaction[] = [];
  for (let w = 0; w < 8; w += 1) {
    const to = new Date(now - w * WEEK).toISOString();
    const from = new Date(now - (w + 1) * WEEK).toISOString();
    const list = await storeHubGet<PxTransaction[]>(`/transactions?storeId=${storeId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    if (Array.isArray(list)) tx.push(...list);
  }
  return { products: productCache.rows, inventory: Array.isArray(inventory) ? inventory : [], tx, now };
}

/** โจทย์จากข้อมูลที่ดึงมา · seed = สุ่มรายคน (ไม่มี = ชุดมาตรฐานของแอดมิน) */
export function examFrom(data: PlanData, seed?: string): PlanExam & { generatedAt: string } {
  return { ...buildPlanExam(data.products, data.inventory, data.tx, data.now, seed), generatedAt: new Date(data.now).toISOString() };
}

export async function fetchPlanExam(storeId: string, seed?: string): Promise<PlanExam & { generatedAt: string }> {
  return examFrom(await fetchPlanData(storeId), seed);
}

/** สต็อกในระบบตอนนี้ของสินค้าที่ระบุ (เฉลยโจทย์นับของแบบ real time) */
export async function fetchStockNow(storeId: string, ids: string[]): Promise<Record<string, number | null>> {
  const inventory = await storeHubGet<PxInventory[]>(`/inventory/${storeId}`);
  const map = new Map((Array.isArray(inventory) ? inventory : []).map((r) => [r.productId, typeof r.quantityOnHand === "number" ? r.quantityOnHand : null]));
  return Object.fromEntries(ids.map((id) => [id, map.has(id) ? (map.get(id) as number | null) : null]));
}
