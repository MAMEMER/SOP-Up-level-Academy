import Link from "next/link";
import { FileText } from "lucide-react";
import { employeeCodeForEmail } from "../lib/employee-directory.ts";
import { isAssigned, isSubmitted, setIsOpen } from "../lib/exam-run.ts";
import { fetchAttemptSummaries, fetchOpenSetSummaries, fetchSetSummaries } from "../lib/exam-run-store.ts";

// แถบเตือนข้อสอบออนไลน์ที่ยังไม่ได้ส่ง — ขึ้นบนหน้าหลักพนักงานจนกว่าจะส่ง (หรือชุดปิด).
// อ่านเฉพาะชุดที่เปิด + ฟิลด์ที่ใช้ (ไม่โหลดข้อสอบทั้งชุดทุกครั้งที่เปิดหน้าหลัก).
// อ่านพลาด = ไม่ขึ้นแถบ (ไม่ทำให้หน้าพัง). ไม่ผูก KPI / เงินเดือน.
export async function ExamBanner({ email }: { email: string | null | undefined }) {
  const staffCode = employeeCodeForEmail(email);
  if (!staffCode) return null;
  try {
    const now = Date.now();
    const [openSets, attempts] = await Promise.all([fetchOpenSetSummaries(), fetchAttemptSummaries(staffCode)]);
    const attemptBySet = new Map(attempts.map((a) => [a.setId, a]));
    // งานที่เริ่มไว้แล้วยังทำต่อได้แม้ชุดถูกปิดระหว่างทำ
    const running = attempts.filter((a) => !isSubmitted(a, now));
    const openIds = new Set(openSets.map((s) => s.id));
    const extra = await fetchSetSummaries(running.map((a) => a.setId).filter((id) => !openIds.has(id)));
    const pending = [...openSets, ...extra].filter((s) => {
      if (!isAssigned(s, staffCode)) return false;
      const a = attemptBySet.get(s.id);
      if (a) return !isSubmitted(a, now);
      return setIsOpen(s, now);
    });
    if (!pending.length) return null;
    const first = pending.find((s) => attemptBySet.has(s.id)) || pending[0];
    const started = attemptBySet.has(first.id);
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
