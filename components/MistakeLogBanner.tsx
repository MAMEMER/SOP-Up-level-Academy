import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { employeeCodeForEmail } from "../lib/employee-directory.ts";
import { fetchMistakes } from "../lib/kpi-v2-store.ts";
import { isVoided } from "../lib/mistake-log.ts";

// แถบเตือนบันทึกความผิดที่ยังไม่เคยเปิดดู — ขึ้นบนหน้าหลักของเจ้าของบันทึกเท่านั้น
// (เนมขอ 16 ธ.ค. 69: มีหัวข้อบันทึกความผิดใหม่ต้องมีการแจ้งเตือนให้พนักงานเห็น).
// อ่านพลาด = ไม่ขึ้นแถบ (ไม่ทำให้หน้าพัง).
export async function MistakeLogBanner({ email }: { email: string | null | undefined }) {
  if (!email) return null;
  try {
    const staffCode = employeeCodeForEmail(email);
    if (!staffCode) return null;
    const records = await fetchMistakes(staffCode);
    const unseen = records.filter((record) => !record.seenAt && !isVoided(record));
    if (unseen.length === 0) return null;
    return (
      <Link href="/mistakes" className="sdoc-banner">
        <AlertTriangle className="sdoc-banner-icon" aria-hidden />
        <span className="sdoc-banner-body">
          <span className="sdoc-banner-tag">ยังไม่ได้เปิดดู</span>
          <span className="sdoc-banner-title">
            {unseen.length > 1 ? `มีบันทึกความผิดใหม่ ${unseen.length} รายการ` : "มีบันทึกความผิดใหม่"}
          </span>
          <span className="sdoc-banner-detail">เปิดดูได้ที่บันทึกความผิดของฉัน</span>
        </span>
        <span className="sdoc-banner-cta">เปิดดู</span>
      </Link>
    );
  } catch {
    return null;
  }
}
