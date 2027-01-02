import Link from "next/link";
import { Megaphone } from "lucide-react";
import { fetchMeetingNotes } from "../lib/meeting-notes.ts";

// แถบเตือนบันทึกการประชุมที่ยังไม่รับทราบ — ขึ้นบนหน้าหลักพนักงานจนกว่าจะกดรับทราบ
// (เนมขอ 9 ธ.ค. 69: มีหัวข้อประชุมใหม่/อัปเดต ต้องมีการแจ้งเตือนให้พนักงานเห็น).
// อ่านพลาด = ไม่ขึ้นแถบ (ไม่ทำให้หน้าพัง).
function thaiDay(date: string) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  return new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export async function MeetingNotesBanner({ email }: { email: string | null | undefined }) {
  if (!email) return null;
  try {
    const clean = email.trim().toLowerCase();
    const notes = await fetchMeetingNotes();
    const unread = notes.filter(
      (note) =>
        !(note.acknowledgedBy || []).includes(clean) &&
        (!note.requiredStaffEmails?.length || note.requiredStaffEmails.some((required) => required.toLowerCase() === clean))
    );
    if (unread.length === 0) return null;
    const latest = unread[0];
    return (
      <Link href="/meeting-notes" className="sdoc-banner">
        <Megaphone className="sdoc-banner-icon" aria-hidden />
        <span className="sdoc-banner-body">
          <span className="sdoc-banner-tag">ยังไม่รับทราบ</span>
          <span className="sdoc-banner-title">
            {unread.length > 1 ? `มีบันทึกการประชุมใหม่ ${unread.length} เรื่อง` : "มีบันทึกการประชุมใหม่"}
          </span>
          <span className="sdoc-banner-detail">
            {latest.title}
            {latest.meetingTime ? ` · นัดหมาย ${thaiDay(latest.date)} เวลา ${latest.meetingTime} น. (clock-in ตามเวลานี้)` : ""}
          </span>
        </span>
        <span className="sdoc-banner-cta">เปิดอ่าน</span>
      </Link>
    );
  } catch {
    return null;
  }
}
