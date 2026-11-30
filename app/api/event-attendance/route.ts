import { NextResponse } from "next/server";
import { requireUser } from "../../../lib/auth.ts";
import { isOwner } from "../../../lib/owner.ts";
import { loadEventAttendance } from "../../../lib/event-attendance-server.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bangkokToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);

export async function GET(request: Request) {
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const month = new URL(request.url).searchParams.get("month") || bangkokToday().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "bad_month" }, { status: 400 });
  try {
    return NextResponse.json(await loadEventAttendance(month, bangkokToday()));
  } catch (error) {
    return NextResponse.json({ error: "read_failed", detail: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
