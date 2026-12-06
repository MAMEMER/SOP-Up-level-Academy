import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb, hasAdminCredentials } from "./firebase-admin.ts";
import { normalizeAlert, normalizeRow, type AuditAlert, type AuditRow } from "./audit-log.ts";

// อ่าน log แอดมินให้หน้า /admin/audit-log (เฉพาะเจ้าของ) — ดู lib/audit-log.ts
export const AUDIT_COLLECTION = "admin_logs";
export const ALERT_COLLECTION = "admin_audit_alerts";
const MAX_ROWS = 1500;

export async function getAuditRows(fromMs: number, toMs: number): Promise<{ rows: AuditRow[]; capped: boolean }> {
  if (!hasAdminCredentials()) return { rows: [], capped: false };
  const snap = await adminDb()
    .collection(AUDIT_COLLECTION)
    .where("timestamp", ">=", Timestamp.fromMillis(fromMs))
    .where("timestamp", "<=", Timestamp.fromMillis(toMs))
    .orderBy("timestamp", "desc")
    .limit(MAX_ROWS)
    .get();
  return { rows: snap.docs.map((d) => normalizeRow(d.id, d.data())), capped: snap.size >= MAX_ROWS };
}

export async function getAuditAlerts(sinceMs: number): Promise<AuditAlert[]> {
  if (!hasAdminCredentials()) return [];
  const snap = await adminDb()
    .collection(ALERT_COLLECTION)
    .where("at", ">=", sinceMs)
    .orderBy("at", "desc")
    .limit(200)
    .get();
  return snap.docs.map((d) => normalizeAlert(d.id, d.data()));
}

/** จำนวนแจ้งเตือนที่ยังไม่มีเจ้าของกด "ตรวจแล้ว" (14 วันล่าสุด) — ใช้บน hub */
export async function countUnseenAlerts(): Promise<number> {
  if (!hasAdminCredentials()) return 0;
  const alerts = await getAuditAlerts(Date.now() - 14 * 24 * 3600 * 1000);
  return alerts.filter((a) => !a.seen).length;
}

export async function markAlertSeen(id: string, by: string): Promise<void> {
  await adminDb().collection(ALERT_COLLECTION).doc(id.slice(0, 400)).update({
    seen: true,
    seenBy: by,
    seenAt: FieldValue.serverTimestamp()
  });
}
