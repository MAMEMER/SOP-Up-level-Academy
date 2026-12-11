import Link from "next/link";
import { FileText } from "lucide-react";
import { employeeCodeForEmail } from "../lib/employee-directory.ts";
import { attemptId, isAssigned, isSubmitted, setIsOpen } from "../lib/exam-run.ts";
import { fetchAttempts, fetchSets } from "../lib/exam-run-store.ts";

// แถบเตือนข้อสอบออนไลน์ที่ยังไม่ได้ส่ง — ขึ้นบนหน้าหลักพนักงานจนกว่าจะส่ง (หรือชุดปิด).
// อ่านพลาด = ไม่ขึ้นแถบ (ไม่ทำให้หน้าพัง). ไม่ผูก KPI / เงินเดือน.
export async function ExamBanner({ email }: { email: string | null | undefined }) {
  const staffCode = employeeCodeForEmail(email);
  if (!staffCode) return null;
  try {
    const now = Date.now();
    const [sets, attempts] = await Promise.all([fetchSets(), fetchAttempts({ staffCode })]);
    const byId = new Map(attempts.map((a) => [a.id, a]));
    const pending = sets.filter((s) => {
      if (!isAssigned(s, staffCode)) return false;
      const a = byId.get(attemptId(s.id, staffCode));
      if (a) return !isSubmitted(a, now);
      return setIsOpen(s, now);
    });
    if (!pending.length) return null;
    const first = pending[0];
    const started = byId.has(attemptId(first.id, staffCode));
    return (
      <Link href={`/exam?set=${encodeURIComponent(first.id)}`} className="sdoc-banner exam-banner">
        <FileText className="sdoc-banner-icon" aria-hidden />
        <span className="sdoc-banner-body">
          <span className="sdoc-banner-tag">{started ? "ทำค้างอยู่" : "ข้อสอบใหม่"}</span>
          <span className="sdoc-banner-title">{pending.length > 1 ? `มีข้อสอบที่ต้องทำ ${pending.length} ชุด` : "มีข้อสอบที่ต้องทำ"}</span>
          <span className="sdoc-banner-detail">{first.title} · {first.durationMin} นาที</span>
        </span>
        <span className="sdoc-banner-cta">{started ? "ทำต่อ" : "เปิดดู"}</span>
      </Link>
    );
  } catch {
    return null;
  }
}
