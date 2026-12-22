// Minimal server-side Firestore access for the SOP manual-entry records (complaint /
// assigned work / attendance) so they PERSIST on Vercel — the old local-JSON store is
// wiped on every serverless cold start.
//
// SECURITY (fix 1): these run server-side, so when the service account is configured
// (production) they go through the Admin SDK, which bypasses Firestore rules. That lets
// the rules for these collections be locked to server-only (`if false`) instead of the
// old world-open `if true`. When no admin credentials are present (local `npm run dev`)
// they fall back to the public-key REST API so the app still runs without a key. The
// Admin SDK is imported dynamically so `firebase-admin` never enters any client bundle.

// True only when the service-account env is present (production). Checked without
// importing firebase-admin so this module stays safe to pull into any server file.
function hasAdmin(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
  );
}

async function admin() {
  const { adminDb } = await import("./firebase-admin.ts");
  return adminDb();
}

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "up-level-guild";
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAKxWv3FI7HrdrRlnJhsQbJ-97Pb_sdiOQ";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

type Primitive = string | number | boolean;
type FieldValue = Primitive | string[];

function encodeValue(value: FieldValue): Record<string, unknown> {
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => ({ stringValue: String(item) })) } };
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "boolean") return { booleanValue: value };
  return { stringValue: String(value) };
}

function encodeFields(obj: Record<string, FieldValue | undefined>) {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    fields[key] = encodeValue(value);
  }
  return fields;
}

function decodeValue(v: Record<string, unknown>): FieldValue | undefined {
  if ("stringValue" in v) return v.stringValue as string;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("arrayValue" in v) {
    const values = (v.arrayValue as { values?: Record<string, unknown>[] })?.values || [];
    return values.map((item) => String(decodeValue(item) ?? ""));
  }
  return undefined;
}

function decodeDoc(doc: { fields?: Record<string, Record<string, unknown>> }): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(doc.fields || {})) {
    const decoded = decodeValue(value);
    if (decoded !== undefined) out[key] = decoded;
  }
  return out;
}

/** Reads a collection, optionally filtered by exact string fields. Returns [] on error. */
export async function restListCollection<T>(collection: string, equals: Record<string, string> = {}): Promise<T[]> {
  const fields = Object.entries(equals);
  if (hasAdmin()) {
    try {
      const ref = (await admin()).collection(collection);
      let query: FirebaseFirestore.Query = ref;
      for (const [key, value] of fields) query = query.where(key, "==", value);
      const snap = await query.get();
      return snap.docs.map((d) => d.data() as T);
    } catch {
      return [];
    }
  }
  const docs: T[] = [];
  let pageToken = "";
  try {
    if (fields.length) {
      const filters = fields.map(([fieldPath, stringValue]) => ({
        fieldFilter: { field: { fieldPath }, op: "EQUAL", value: { stringValue } }
      }));
      const where = filters.length === 1 ? filters[0] : { compositeFilter: { op: "AND", filters } };
      const res = await fetch(`${BASE}:runQuery?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], where } })
      });
      if (!res.ok) return [];
      for (const row of await res.json()) if (row.document) docs.push(decodeDoc(row.document) as T);
      return docs;
    }
    do {
      const url = `${BASE}/${collection}?key=${API_KEY}&pageSize=300${pageToken ? `&pageToken=${pageToken}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) break;
      const data = (await res.json()) as { documents?: Array<{ fields?: Record<string, Record<string, unknown>> }>; nextPageToken?: string };
      for (const doc of data.documents || []) docs.push(decodeDoc(doc) as T);
      pageToken = data.nextPageToken || "";
    } while (pageToken);
  } catch {
    return docs;
  }
  return docs;
}

/**
 * Upserts a document by id. Uses a field-scoped updateMask so it MERGES the provided
 * fields into an existing doc (rather than replacing it) — e.g. a clock-in sync won't
 * wipe a leave record already on the same schedule_actual doc. Creates the doc if new.
 */
export async function restUpsertDoc(collection: string, docId: string, data: Record<string, FieldValue | undefined>): Promise<void> {
  if (hasAdmin()) {
    // set(..., { merge: true }) mirrors the field-scoped updateMask: only the provided
    // fields are written, so a clock-in sync won't wipe a leave record on the same doc.
    const clean: Record<string, FieldValue> = {};
    for (const [key, value] of Object.entries(data)) if (value !== undefined) clean[key] = value;
    await (await admin()).collection(collection).doc(docId).set(clean, { merge: true });
    return;
  }
  const fields = encodeFields(data);
  const mask = Object.keys(fields)
    .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
    .join("&");
  const url = `${BASE}/${collection}/${encodeURIComponent(docId)}?key=${API_KEY}&${mask}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`Firestore upsert failed: ${res.status}`);
}

/** Removes a document. Used by the manual KPI inputs so a mis-typed record can be undone. */
export async function restDeleteDoc(collection: string, docId: string): Promise<void> {
  if (hasAdmin()) {
    await (await admin()).collection(collection).doc(docId).delete();
    return;
  }
  const url = `${BASE}/${collection}/${encodeURIComponent(docId)}?key=${API_KEY}`;
  const res = await fetch(url, { method: "DELETE", cache: "no-store" });
  if (!res.ok && res.status !== 404) throw new Error(`Firestore delete failed: ${res.status}`);
}
