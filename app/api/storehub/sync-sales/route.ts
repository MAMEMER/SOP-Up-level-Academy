import { NextResponse } from "next/server";
import { isCronOrAdmin } from "../../../../lib/cron-auth.ts";
import { hasStoreHubCreds } from "../../../../lib/storehub-api.ts";
import { hasAdminCredentials } from "../../../../lib/firebase-admin.ts";
import { isPeriod } from "../../../../lib/peer-review.ts";
import { storeHubEmployees, storeHubSales } from "../../../../lib/storehub-sales-store.ts";
import { refreshEventSignups } from "../../../../lib/event-attendance-server.ts";
import { SYNC_FRESH_MS } from "../../../../lib/storehub-sales-plan.ts";

// Keeps the per-day bill store (sop_storehub_tx_days) current so score and sales pages read
// Firestore instead of waiting on StoreHub. The range is the one those pages ask for: the month
// plus the 56 days before it (the old per-shift target uses that history).
// The same run refreshes the stored event sign-up rows (lib/event-attendance-server.ts).
// Cron every 10 minutes for the current month · an admin can call ?month=YYYY-MM to backfill.

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!(await isCronOrAdmin(request))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!hasStoreHubCreds()) return NextResponse.json({ error: "storehub_not_configured" }, { status: 503 });
  if (!hasAdminCredentials()) return NextResponse.json({ error: "firebase_not_configured" }, { status: 503 });

  const asked = new URL(request.url).searchParams.get("month") || undefined;
  const month = isPeriod(asked) ? asked : new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
  const [year, m] = month.split("-").map(Number);
  const first = Date.UTC(year, m - 1, 1) - 7 * 3600000;
  const started = Date.now();
  try {
    // คนสมัครงานจากชีต Apps Script (ชีตหลับตื่นช้า) — เก็บสำเนาให้หน้าเว็บอ่าน ล้มเหลวไม่ทำให้รอบนี้พัง
    const signups = refreshEventSignups().then((v) => v.sources.map((s) => `${s.id}:${s.ok ? s.rows : "fail"}`).join(" "), () => "failed");
    const [sold, employees] = await Promise.all([storeHubSales(first - 56 * 86400000, Date.UTC(year, m, 1) - 7 * 3600000, SYNC_FRESH_MS), storeHubEmployees()]);
    return NextResponse.json({ ok: true, month, bills: sold.transactions.length, fetchedDays: sold.fetchedDays, staleDays: sold.staleDays, employees: employees.length, signups: await signups, ms: Date.now() - started });
  } catch (error) {
    return NextResponse.json({ ok: false, month, error: error instanceof Error ? error.message : "sync_failed", ms: Date.now() - started }, { status: 502 });
  }
}
