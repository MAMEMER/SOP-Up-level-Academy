import { NextResponse } from "next/server";
import { requireUser } from "../../../lib/auth.ts";
import { isOwner } from "../../../lib/owner.ts";
import { loadDayRoster, loadEventAttendance, markSignupPaid } from "../../../lib/event-attendance-server.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type U = Awaited<ReturnType<typeof requireUser>>;
/** เจ้าของ + แอดมินทุกคน (ไม่ใช่ตอนสวมรอยเป็นพนักงาน) */
const canSee = (user: U) => !user.isImpersonating && (isOwner(user.actualEmail) || user.role === "admin");

const bangkokToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);

export async function GET(request: Request) {
  const user = await requireUser();
  if (!canSee(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const date = params.get("date");
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "bad_date" }, { status: 400 });
    try {
      return NextResponse.json(await loadDayRoster(date), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return NextResponse.json({ error: "read_failed", detail: error instanceof Error ? error.message : String(error) }, { status: 500 });
    }
  }
  const month = params.get("month") || bangkokToday().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "bad_month" }, { status: 400 });
  try {
    return NextResponse.json(await loadEventAttendance(month, bangkokToday()));
  } catch (error) {
    return NextResponse.json({ error: "read_failed", detail: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!canSee(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { action?: string; ref?: string } | null;
  if (body?.action !== "mark-paid" || typeof body.ref !== "string" || body.ref.length > 300) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    await markSignupPaid(body.ref, `sop:${user.actualEmail}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: "mark_failed", detail: error instanceof Error ? error.message : String(error) }, { status: 502 });
  }
}
