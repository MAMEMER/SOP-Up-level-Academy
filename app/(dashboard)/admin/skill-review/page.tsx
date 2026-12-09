import { redirect } from "next/navigation";
import { requireUser } from "../../../../lib/auth.ts";

// ซ่อนหน้าประเมิน skill รายสัปดาห์ทั้งหน้า (เนม 9 ธ.ค. 2569) — เข้าลิงก์ตรงก็เด้งกลับหน้าแอดมิน.
// ข้อมูลที่เคยบันทึกไว้ยังอยู่ครบ (lib/skill-review-store.ts ไม่ถูกแตะ); โค้ดหน้าเดิมดูได้จาก git history.
export default async function AdminSkillReviewPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  redirect("/admin");
}
