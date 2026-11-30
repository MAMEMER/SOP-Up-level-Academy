import { redirect } from "next/navigation";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { EventAttendanceCalendar } from "../../../../components/EventAttendanceCalendar.tsx";

export const dynamic = "force-dynamic";

export default async function EventAttendancePage() {
  const user = await requireUser();
  if (user.isImpersonating || !(isOwner(user.actualEmail) || user.role === "admin")) redirect("/admin");
  return <main className="page"><EventAttendanceCalendar /></main>;
}
