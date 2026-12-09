import Link from "next/link";
import { revalidatePath } from "next/cache";
import { requireUser } from "../../../lib/auth.ts";
import { listStaff } from "../../../lib/staff-store.ts";
import { fetchMeetingNote, fetchMeetingNotes, saveMeetingNote } from "../../../lib/meeting-notes.ts";

// บันทึกการประชุม — พนักงานทุกคนเห็นรายการเดียวกัน กดรับทราบทีละคน (เก็บด้วยอีเมลที่ล็อกอิน)
// เพื่อให้แอดมินตามได้ว่าใครยังไม่อ่าน. สร้าง/แก้บันทึกทำที่ /admin/meeting-notes เท่านั้น.

export const dynamic = "force-dynamic";

function thaiDate(date: string) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

async function acknowledgeAction(formData: FormData) {
  "use server";
  const user = await requireUser();
  if (user.isImpersonating) return;
  const id = String(formData.get("id") || "");
  const note = await fetchMeetingNote(id);
  if (!note || note.acknowledgedBy.includes(user.email)) return;
  await saveMeetingNote({ ...note, acknowledgedBy: [...note.acknowledgedBy, user.email] });
  revalidatePath("/meeting-notes");
}

export default async function MeetingNotesPage() {
  const user = await requireUser();
  const [notes, staff] = await Promise.all([fetchMeetingNotes().catch(() => []), listStaff().catch(() => [])]);
  const nameByEmail = new Map(staff.map((person) => [person.email, person.name]));

  return (
    <main className="page">
      <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ประชุมทีม</p>
          <h2>บันทึกการประชุม</h2>
          <p>อ่านทุกเรื่องที่ประชุมกันไว้ · กดรับทราบเพื่อยืนยันว่าอ่านแล้ว</p>
        </div>
      </section>

      {notes.length === 0 ? (
        <section className="owner-ops__panel"><p className="owner-ops__empty">ยังไม่มีบันทึกการประชุม</p></section>
      ) : (
        notes.map((note) => {
          const acknowledged = note.acknowledgedBy.includes(user.email);
          return (
            <section className="owner-ops__panel" key={note.id}>
              <div className="section-heading">
                <p className="eyebrow">{thaiDate(note.date)}</p>
                <h3>{note.title}</h3>
              </div>
              <p className="skill-review__criteria">{note.detail}</p>
              <small className="skill-review__meta">
                รับทราบแล้ว {note.acknowledgedBy.length} คน
                {note.acknowledgedBy.length
                  ? `: ${note.acknowledgedBy.map((email) => nameByEmail.get(email) || email).join(", ")}`
                  : ""}
              </small>
              {acknowledged ? (
                <p className="input-status success">คุณรับทราบแล้ว</p>
              ) : (
                <form action={acknowledgeAction}>
                  <input type="hidden" name="id" value={note.id} />
                  <button type="submit" className="primary-action">รับทราบแล้ว</button>
                </form>
              )}
            </section>
          );
        })
      )}
    </main>
  );
}
