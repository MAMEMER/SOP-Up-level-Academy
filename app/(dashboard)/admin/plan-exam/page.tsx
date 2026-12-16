import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "../../../../lib/auth.ts";
import { hasStoreHubCreds } from "../../../../lib/storehub-api.ts";
import { fetchPlanExam } from "../../../../lib/plan-exam-server.ts";
import { branchConfigs } from "../../../../lib/store-config.ts";
import { PlanExamView } from "../../../../components/PlanExamView.tsx";

// โจทย์สอบสกิล "วางแผนสินค้าและตัวเลข" จากยอดขาย + สต็อกจริงของสาขาใน StoreHub · เปิดหน้า = ดึงตัวเลขของวันนั้น

export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<{ branch?: string }> };

export default async function PlanExamPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const params = searchParams ? await searchParams : {};
  const branches = branchConfigs.filter((b) => b.storeHubStoreId).map((b) => ({ key: b.key, name: b.shortName, storeId: b.storeHubStoreId as string }));
  const branch = branches.find((b) => b.key === params.branch) || branches[0];

  let exam: Awaited<ReturnType<typeof fetchPlanExam>> | null = null;
  let error = "";
  if (!hasStoreHubCreds()) error = "ยังไม่ได้ตั้งค่า StoreHub";
  else {
    try {
      exam = await fetchPlanExam(branch.storeId);
    } catch {
      error = "ดึงข้อมูลจาก StoreHub ไม่สำเร็จ ลองกดดึงตัวเลขใหม่อีกครั้ง";
    }
  }

  return (
    <main className="page plan-exam">
      <Link href="/admin/staff-eval#skills" className="back-link">← กลับแบบประเมินพนักงาน</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">สกิล วางแผนสินค้าและตัวเลข · ข้อมูลจริงจาก StoreHub</p>
          <h2>โจทย์สอบวางแผนสินค้า</h2>
          <p>เปิดหน้านี้ = ดึงยอดขาย 8 สัปดาห์และสต็อกของสาขาตอนนี้ แล้วสร้างโจทย์ให้เอง โจทย์ 1 ใบสั่งของ 10 รายการ · โจทย์ 2 นับของจริงว่าเหลือกี่ชิ้น</p>
        </div>
      </section>
      <nav className="plan-exam__branches" aria-label="เลือกสาขา">
        {branches.map((b) => (
          <Link key={b.key} href={`/admin/plan-exam?branch=${b.key}`} aria-current={b.key === branch.key ? "page" : undefined}>สาขา{b.name}</Link>
        ))}
      </nav>
      {exam ? <PlanExamView exam={exam} branchKey={branch.key} branchName={branch.name} /> : <p className="plan-exam__error">{error}</p>}
    </main>
  );
}
