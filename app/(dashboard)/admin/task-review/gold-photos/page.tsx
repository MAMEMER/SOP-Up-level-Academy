import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "../../../../../lib/auth.ts";
import { adminDb, hasAdminCredentials } from "../../../../../lib/firebase-admin.ts";
import { displayNameFor } from "../../../../../lib/employee-directory.ts";
import { WORK_PROJECTS_COLLECTION, type WorkProject } from "../../../../../lib/work-projects.ts";
import { WORK_TARGETS_COLLECTION, type TargetRecord } from "../../../../../lib/work-targets.ts";
import { buildReviewRows, pickGoldPhotoProject, reviewSummary } from "../../../../../lib/gold-photo-review.ts";
import { GoldPhotoReview } from "../../../../../components/GoldPhotoReview.tsx";

// หน้าตรวจงานของเจ้าของ (อ่านอย่างเดียว): งานทักลูกค้า Gold+ ขอรูป — ใครได้รูปแล้ว ใครทักแล้ว
// ใครไม่สะดวก ใครยังไม่ทัก และแอดมินคนไหนเป็นคนบันทึก. เบอร์โทรไม่ถูกส่งมาที่หน้านี้.
export const dynamic = "force-dynamic";

export default async function GoldPhotoReviewPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");

  let project: WorkProject | null = null;
  const records: Record<string, TargetRecord> = {};
  let loadError = false;

  if (hasAdminCredentials()) {
    try {
      const snap = await adminDb().collection(WORK_PROJECTS_COLLECTION).get();
      project = pickGoldPhotoProject(snap.docs.map((d) => d.data() as WorkProject));
      if (project) {
        const rs = await adminDb().collection(WORK_TARGETS_COLLECTION).where("projectId", "==", project.id).get();
        for (const d of rs.docs) {
          const r = d.data() as TargetRecord;
          records[r.key] = r;
        }
      }
    } catch {
      loadError = true;
    }
  } else {
    loadError = true;
  }

  const targets = project?.targets || [];
  const rows = buildReviewRows(targets, records, displayNameFor);
  const summary = reviewSummary(targets, records);

  return (
    <main className="page ti-page">
      <Link href="/admin/task-review" className="back-link">← กลับ หน้าตรวจงาน</Link>
      <header className="ti-hero">
        <div>
          <h2>ตรวจงานลูกค้า Gold+</h2>
          <p>อ่านอย่างเดียว · ใครได้รูปแล้ว ใครทักแล้ว ใครไม่สะดวก ใครยังไม่ทัก และแอดมินคนไหนเป็นคนบันทึก</p>
        </div>
      </header>
      {loadError ? <p className="tg__muted">โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชอีกครั้ง</p> : null}
      {!loadError && !project ? <p className="tg__muted">ไม่พบงานทักลูกค้า Gold+</p> : null}
      {project ? <GoldPhotoReview rows={rows} summary={summary} title={project.title} /> : null}
    </main>
  );
}
