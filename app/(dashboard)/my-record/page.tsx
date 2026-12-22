import Link from "next/link";
import { canWrite, requireUser } from "../../../lib/auth.ts";
import { employeeCodeForEmail } from "../../../lib/employee-directory.ts";
import { listStaff } from "../../../lib/staff-store.ts";
import { formatWorkDate } from "../../../lib/workflow-records.ts";
import { isPeriod } from "../../../lib/peer-review.ts";
import { positionLabels } from "../../../lib/kpi-v2-score.ts";
import { StaffRecordView } from "../../../components/StaffRecordView.tsx";

// คะแนนทั้งหมดของฉัน — พนักงานดูผลงานของตัวเองแบบสด (แชมป์สั่ง 22 ธ.ค. 69).
// รหัสพนักงานมาจากบัญชีที่ล็อกอินเท่านั้น ไม่รับจาก URL จึงเปิดดูของคนอื่นไม่ได้.

export const dynamic = "force-dynamic";

const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์" };

export default async function MyRecordPage({ searchParams }: { searchParams?: Promise<{ period?: string }> }) {
  const user = await requireUser();
  const params = searchParams ? await searchParams : {};
  const today = formatWorkDate();
  const period = isPeriod(params.period) ? params.period : today.slice(0, 7);
  const code = employeeCodeForEmail(user.email);
  const staff = code ? (await listStaff().catch(() => [])).find((p) => p.code === code && p.active) : undefined;

  return (
    <main className="page staff-record">
      <Link href="/my-view" className="back-link">← กลับหน้างานของฉัน</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">คะแนนทั้งหมดของฉัน</p>
          <h2>{staff ? staff.displayName || staff.name : "ยังไม่พบข้อมูลพนักงาน"}</h2>
          <p>
            {staff
              ? `${BRANCH_LABEL[staff.branch] || staff.branch}${staff.position ? ` · ${positionLabels[staff.position]}` : ""} · ทุกคะแนนของเรา ได้จากไหน เท่าไร อัปเดตทุกครั้งที่เปิดหน้านี้ เห็นเฉพาะของตัวเอง`
              : "บัญชีนี้ยังไม่ได้ผูกกับรหัสพนักงาน ติดต่อแอดมิน"}
          </p>
        </div>
      </section>
      {staff ? (
        <StaffRecordView
          person={{ code: staff.code, name: staff.displayName || staff.name, branch: staff.branch, position: staff.position, fullTime: staff.employmentType === "full_time" }}
          period={period}
          today={today}
          mode="self"
          canEdit={canWrite(user)}
        />
      ) : null}
    </main>
  );
}
