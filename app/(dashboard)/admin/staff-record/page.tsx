import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { employeeDirectory } from "../../../../lib/employee-directory.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { formatWorkDate } from "../../../../lib/workflow-records.ts";
import { positionLabels } from "../../../../lib/kpi-v2-score.ts";
import { isPeriod } from "../../../../lib/peer-review.ts";
import { StaffRecordView, type RecordPerson as Person } from "../../../../components/StaffRecordView.tsx";

// ผลงานรายคน — เจ้าของเลือกดูได้ทุกคน. เนื้อหาอยู่ใน components/StaffRecordView.tsx (พนักงานดูของตัวเองที่ /my-record).

export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<{ staff?: string; period?: string }> };
const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์" };

async function loadPeople(): Promise<Person[]> {
  const staff = await listStaff().catch(() => []);
  const fromStore = staff
    .filter((p) => p.active && p.code && (p.onRoster || p.onSchedule))
    .map((p) => ({ code: p.code, name: p.displayName || p.name || p.code, branch: p.branch, position: p.position, fullTime: p.employmentType === "full_time" }));
  if (fromStore.length) return fromStore;
  return employeeDirectory.map((e) => ({ code: e.code, name: e.displayName, branch: e.branch, fullTime: e.employmentType === "full_time" }));
}

export default async function StaffRecordPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) redirect("/admin");
  const params = searchParams ? await searchParams : {};
  const today = formatWorkDate();
  const period = isPeriod(params.period) ? params.period : today.slice(0, 7);
  const people = await loadPeople();
  // รับทั้งรหัส (UP-003) และชื่อ (Boom) — พิมพ์ลิงก์เองได้ไม่ต้องจำรหัส
  const wanted = (params.staff || "").trim().toLowerCase();
  const person = wanted ? people.find((p) => p.code.toLowerCase() === wanted) || people.find((p) => p.name.toLowerCase() === wanted) : undefined;

  const picker = (
    <nav className="sr-people" aria-label="เลือกพนักงาน">
      {people.map((p) => (
        <Link key={p.code} href={`/admin/staff-record?staff=${encodeURIComponent(p.code)}`} aria-current={p.code === person?.code ? "page" : undefined}>
          {p.name}<small>{BRANCH_LABEL[p.branch] || p.branch}</small>
        </Link>
      ))}
    </nav>
  );

  if (!person) {
    return (
      <main className="page staff-record">
        <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
        <p className="sr-note"><Link href="/admin/scores">ดูภาพรวมทุกคน</Link></p>
        <section className="board-hero"><div>
          <p className="eyebrow">ผลงานรายคน · เจ้าของ</p>
          <h2>เลือกพนักงาน</h2>
          <p>ดูทุกคะแนนของคนนั้นในหน้าเดียว ว่าได้จากไหน เท่าไร แล้วกดไปหน้าต้นทางได้</p>
        </div></section>
        {picker}
      </main>
    );
  }

  return (
    <main className="page staff-record">
      <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
        <p className="sr-note"><Link href="/admin/scores">ดูภาพรวมทุกคน</Link></p>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ผลงานรายคน · เจ้าของ</p>
          <h2>{person.name}</h2>
          <p>{BRANCH_LABEL[person.branch] || person.branch} · {person.position ? positionLabels[person.position] : person.fullTime ? "ประจำ" : "พาร์ทไทม์"} · ทุกคะแนนของคนนี้ ได้จากไหน เท่าไร หน้านี้อ่านอย่างเดียว จะแก้ให้กดไปหน้าต้นทางของหมวดนั้น</p>
        </div>
      </section>
      {picker}

      <StaffRecordView person={person} period={period} today={today} mode="owner" canEdit />
    </main>
  );
}
