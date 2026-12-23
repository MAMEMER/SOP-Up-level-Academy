import "server-only";
import { adminDb } from "./firebase-admin.ts";
import { storeHubGet } from "./storehub-api.ts";
import { CACHE_VERSION, DAY_MS, FRESH_MS, bkkDate, chunkDays, datesBetween, dayStartMs, daysToFetch, isFinalRead, type DayMeta } from "./storehub-sales-plan.ts";

// StoreHub bills, kept one document per branch per Bangkok day in Firestore.
// Pages used to pull about three months of bills from StoreHub on every load (roughly 38 calls,
// each spaced 350 ms). Closed days never change, so they are stored once and read back; only the
// last few days are asked for again. A cron (/api/storehub/sync-sales) refreshes those every
// 10 minutes; a page asks StoreHub itself only when the stored copy is older than 45 minutes.

export const TX_DAYS_COLLECTION = "sop_storehub_tx_days";
const EMPLOYEES_DOC = "sop_storehub_cache/employees";
const PRODUCT_CACHE = "sop_storehub_product_cache";
export const STOREHUB_STORES: Record<string, string> = { "6a268170c008ab000760e21a": "bangkae", "6aaa02f0a568500007542756": "senafest" };
const RATE_GAP_MS = 350; // StoreHub allows 3 requests a second
const PAGE_LIMIT = 5000;

export type StoredItem = { productId?: string; name?: string; quantity?: number; total?: number };
export type StoredTx = { refId?: string; employeeId?: string; storeId?: string; transactionTime?: string; transactionType?: string; status?: string; isCancelled?: boolean; total?: number; items?: StoredItem[] };
export type StoredProduct = { id: string; name: string; category: string };
export type StoreHubEmployeeRow = { id?: string; email?: string; firstName?: string };
type DayDoc = DayMeta & { storeId: string; date: string; tx: StoredTx[]; products: StoredProduct[] };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let requests: Promise<unknown> = Promise.resolve();
function limitedGet<T>(path: string): Promise<T> {
  const run = requests.then(async () => { await sleep(RATE_GAP_MS); return storeHubGet<T>(path); });
  requests = run.catch(() => undefined);
  return run;
}

// Firestore rejects undefined, so only fields that are present are written.
function slim(raw: StoredTx): StoredTx {
  const out: StoredTx = {};
  if (typeof raw.refId === "string") out.refId = raw.refId;
  if (typeof raw.employeeId === "string") out.employeeId = raw.employeeId;
  if (typeof raw.storeId === "string") out.storeId = raw.storeId;
  if (typeof raw.transactionTime === "string") out.transactionTime = raw.transactionTime;
  if (typeof raw.transactionType === "string") out.transactionType = raw.transactionType;
  if (typeof raw.status === "string") out.status = raw.status;
  if (typeof raw.isCancelled === "boolean") out.isCancelled = raw.isCancelled;
  if (typeof raw.total === "number" && Number.isFinite(raw.total)) out.total = raw.total;
  if (Array.isArray(raw.items)) out.items = raw.items.map((item) => {
    const kept: StoredItem = {};
    if (typeof item?.productId === "string") kept.productId = item.productId;
    if (typeof item?.name === "string") kept.name = item.name;
    if (typeof item?.quantity === "number" && Number.isFinite(item.quantity)) kept.quantity = item.quantity;
    if (typeof item?.total === "number" && Number.isFinite(item.total)) kept.total = item.total;
    return kept;
  });
  return out;
}

let catalogCache: { at: number; byId: Map<string, StoredProduct> } | undefined;
async function catalog(): Promise<Map<string, StoredProduct>> {
  if (catalogCache && Date.now() - catalogCache.at < 3600000) return catalogCache.byId;
  const rows = await limitedGet<{ id?: string; name?: string; category?: string }[]>("/products");
  if (!Array.isArray(rows) || !rows.length) throw new Error("missing_products");
  const byId = new Map<string, StoredProduct>();
  for (const row of rows) if (row?.id) byId.set(row.id, { id: row.id, name: row.name || "", category: row.category || "" });
  catalogCache = { at: Date.now(), byId };
  return byId;
}

/** A product that left the StoreHub list (deleted or archived) still appears on old bills. */
async function productOutsideCatalog(id: string): Promise<StoredProduct> {
  const ref = adminDb().collection(PRODUCT_CACHE).doc(id);
  const cached = await ref.get();
  if (cached.exists) { const data = cached.data() || {}; return { id, name: String(data.name || ""), category: String(data.category || "") }; }
  const product = await limitedGet<{ id?: string; name?: string; category?: string }>(`/products/${encodeURIComponent(id)}`);
  if (!product || product.id !== id || (!product.name && !product.category)) throw new Error("invalid_product");
  const row = { id, name: product.name || "", category: product.category || "" };
  await ref.set(row);
  return row;
}

async function fetchRange(storeId: string, fromMs: number, toMs: number): Promise<StoredTx[]> {
  const query = new URLSearchParams({ storeId, from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() });
  const rows = await limitedGet<StoredTx[]>(`/transactions?${query}`);
  if (!Array.isArray(rows)) throw new Error("invalid_transactions");
  if (rows.length < PAGE_LIMIT) return rows;
  if (toMs - fromMs <= 3600000) throw new Error("transaction_limit_reached");
  const mid = Math.floor((fromMs + toMs) / 2);
  return [...await fetchRange(storeId, fromMs, mid), ...await fetchRange(storeId, mid, toMs)];
}

async function fetchDays(storeId: string, dates: string[], now: number): Promise<DayDoc[]> {
  const fromMs = dayStartMs(dates[0]), toMs = dayStartMs(dates[dates.length - 1]) + DAY_MS;
  const rows = await fetchRange(storeId, fromMs, toMs);
  const byDate = new Map<string, Map<string, StoredTx>>(dates.map((date) => [date, new Map()]));
  let anonymous = 0;
  for (const raw of rows) {
    const at = Date.parse(raw?.transactionTime || "");
    if (!Number.isFinite(at)) continue;
    const day = byDate.get(bkkDate(at));
    if (!day) continue;
    day.set(raw.refId || `no-ref-${anonymous++}`, slim({ ...raw, storeId: raw.storeId || storeId }));
  }
  const products = await catalog();
  const docs: DayDoc[] = [];
  for (const date of dates) {
    const tx = [...byDate.get(date)!.values()];
    const ids = [...new Set(tx.flatMap((t) => (t.items || []).map((item) => item.productId).filter((id): id is string => Boolean(id))))];
    const used: StoredProduct[] = [];
    for (const id of ids) used.push(products.get(id) || await productOutsideCatalog(id));
    docs.push({ v: CACHE_VERSION, storeId, date, fetchedAt: now, final: isFinalRead(date, now), tx, products: used });
  }
  const db = adminDb();
  const batch = db.batch();
  for (const doc of docs) batch.set(db.collection(TX_DAYS_COLLECTION).doc(`${doc.storeId}_${doc.date}`), doc);
  await batch.commit();
  return docs;
}

export type StoreHubSales = { transactions: StoredTx[]; products: StoredProduct[]; fetchedDays: number; staleDays: number };

async function readSales(fromMs: number, toMs: number, freshMs: number): Promise<StoreHubSales> {
  const dates = datesBetween(fromMs, toMs);
  if (!dates.length) return { transactions: [], products: [], fetchedDays: 0, staleDays: 0 };
  const now = Date.now();
  const snapshot = await adminDb().collection(TX_DAYS_COLLECTION).where("date", ">=", dates[0]).where("date", "<=", dates[dates.length - 1]).get();
  const docs = new Map<string, DayDoc>();
  for (const doc of snapshot.docs) { const data = doc.data() as DayDoc; if (data.storeId && data.date) docs.set(`${data.storeId}_${data.date}`, data); }
  let fetchedDays = 0, staleDays = 0;
  for (const storeId of Object.keys(STOREHUB_STORES)) {
    const stored: Record<string, DayMeta | undefined> = {};
    for (const date of dates) stored[date] = docs.get(`${storeId}_${date}`);
    for (const chunk of chunkDays(daysToFetch(dates, stored, now, freshMs))) {
      try {
        for (const doc of await fetchDays(storeId, chunk, now)) docs.set(`${doc.storeId}_${doc.date}`, doc);
        fetchedDays += chunk.length;
      } catch (error) {
        // StoreHub is down or slow: a stored copy of the same shape is better than an empty page.
        if (chunk.some((date) => docs.get(`${storeId}_${date}`)?.v !== CACHE_VERSION)) throw error;
        staleDays += chunk.length;
      }
    }
  }
  const transactions: StoredTx[] = [];
  const products = new Map<string, StoredProduct>();
  for (const storeId of Object.keys(STOREHUB_STORES)) for (const date of dates) {
    const doc = docs.get(`${storeId}_${date}`);
    if (!doc) continue;
    for (const product of doc.products || []) if (product?.id) products.set(product.id, product);
    for (const tx of doc.tx || []) { const at = Date.parse(tx.transactionTime || ""); if (Number.isFinite(at) && at >= fromMs && at < toMs) transactions.push(tx); }
  }
  return { transactions, products: [...products.values()], fetchedDays, staleDays };
}

// One read at a time: two pages asking for overlapping days must not both fetch them.
let chain: Promise<unknown> = Promise.resolve();
/** Bills of both branches with transactionTime in [fromMs, toMs), plus every product those bills mention. */
export function storeHubSales(fromMs: number, toMs: number, freshMs = FRESH_MS): Promise<StoreHubSales> {
  const run = chain.then(() => readSales(fromMs, toMs, freshMs));
  chain = run.catch(() => undefined);
  return run;
}

let employeesCache: { at: number; rows: StoreHubEmployeeRow[] } | undefined;
const EMPLOYEES_TTL_MS = 3600000;
/** StoreHub cashier list (id, email, first name), refreshed hourly. */
export async function storeHubEmployees(): Promise<StoreHubEmployeeRow[]> {
  if (employeesCache && Date.now() - employeesCache.at < EMPLOYEES_TTL_MS) return employeesCache.rows;
  const ref = adminDb().doc(EMPLOYEES_DOC);
  const snap = await ref.get().catch(() => undefined);
  const stored = snap?.exists ? snap.data() as { fetchedAt?: number; rows?: StoreHubEmployeeRow[] } : undefined;
  if (stored?.rows?.length && typeof stored.fetchedAt === "number" && Date.now() - stored.fetchedAt < EMPLOYEES_TTL_MS) {
    employeesCache = { at: stored.fetchedAt, rows: stored.rows };
    return stored.rows;
  }
  try {
    const list = await limitedGet<StoreHubEmployeeRow[]>("/employees");
    if (!Array.isArray(list) || !list.length) throw new Error("missing_employees");
    const rows = list.map((e) => ({ ...(typeof e.id === "string" ? { id: e.id } : {}), ...(typeof e.email === "string" ? { email: e.email } : {}), ...(typeof e.firstName === "string" ? { firstName: e.firstName } : {}) }));
    employeesCache = { at: Date.now(), rows };
    await ref.set({ fetchedAt: employeesCache.at, rows });
    return rows;
  } catch (error) {
    if (stored?.rows?.length) return stored.rows;
    throw error;
  }
}
