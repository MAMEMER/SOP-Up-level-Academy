import "server-only";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";

// การแบ่งยอดบิลให้คนในกะ — 1 doc ต่อ 1 บิล (id = เลขบิล StoreHub). เจ้าของบิลกดเองที่หน้าคะแนนของตัวเอง.
export const SALE_SPLITS_COLLECTION = "sop_sale_splits";
export type SaleSplitDoc = { refId: string; period: string; workDate: string; branch: string; owner: string; members: string[]; by: string; updatedAt: string };

const docId = (refId: string) => refId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);

export async function fetchSaleSplits(period: string): Promise<Map<string, string[]>> {
  if (!hasAdminCredentials()) return new Map();
  const snap = await adminDb().collection(SALE_SPLITS_COLLECTION).where("period", "==", period).get();
  return new Map(snap.docs.map((doc) => { const data = doc.data() as SaleSplitDoc; return [data.refId, data.members || []]; }));
}

export async function saveSaleSplit(record: SaleSplitDoc): Promise<void> {
  const ref = adminDb().collection(SALE_SPLITS_COLLECTION).doc(docId(record.refId));
  if (record.members.length < 2) await ref.delete();
  else await ref.set(record);
}
