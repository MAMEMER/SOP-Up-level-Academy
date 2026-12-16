import "server-only";
import { storeHubGet } from "./storehub-api.ts";
import { buildPlanExam, type PlanExam, type PxInventory, type PxProduct, type PxTransaction } from "./plan-exam.ts";

const WEEK = 7 * 24 * 3600 * 1000;
let productCache: { at: number; rows: PxProduct[] } | null = null;

/** ดึงสินค้า สต็อกของสาขา และยอดขาย 8 สัปดาห์จาก StoreHub แล้วสร้างโจทย์ (ทีละคำขอ — StoreHub จำกัด 3 ครั้ง/วินาที) */
export async function fetchPlanExam(storeId: string): Promise<PlanExam & { generatedAt: string }> {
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
  return { ...buildPlanExam(productCache.rows, Array.isArray(inventory) ? inventory : [], tx, now), generatedAt: new Date(now).toISOString() };
}
