import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "../../../../lib/auth.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { formatWorkDate } from "../../../../lib/workflow-records.ts";
import { acknowledgeMeetingNote, fetchMeetingNotes, newMeetingNoteId, saveMeetingNote } from "../../../../lib/meeting-notes.ts";

// สร้าง/ดูบันทึกการประชุม — เฉพาะแอดมิน. รายชื่อ "ยังไม่รับทราบ" คิดจากพนักงานที่ยัง active
// และอยู่ในตารางกะ (onRoster || onSchedule) ตอนที่เปิดหน้า ไม่ใช่ ณ ตอนบันทึก.

export const dynamic = "force-dynamic";

function thaiDate(date: string) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

async function createAction(formData: FormData) {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin" || user.isImpersonating) redirect("/");
  const title = String(formData.get("title") || "").trim().slice(0, 200);
  const date = String(formData.get("date") || "").slice(0, 10);
  const meetingTimeRaw = String(formData.get("meetingTime") || "").slice(0, 5);
  const meetingTime = /^\d{2}:\d{2}$/.test(meetingTimeRaw) ? meetingTimeRaw : undefined;
  const detail = String(formData.get("detail") || "").trim().slice(0, 4000);
  const requiredStaffEmails = Array.from(
    new Set(
      formData
        .getAll("requiredStaffEmails")
        .map((value) => String(value).trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (!title || !date || !detail) redirect("/admin/meeting-notes?status=empty");
  await saveMeetingNote({
    id: newMeetingNoteId(),
    title,
    date,
    ...(meetingTime ? { meetingTime } : {}),
    ...(requiredStaffEmails.length ? { requiredStaffEmails } : {}),
    detail,
    createdBy: user.email,
    createdAt: new Date().toISOString(),
    acknowledgedBy: []
  });
  revalidatePath("/admin/meeting-notes");
  revalidatePath("/meeting-notes");
  revalidatePath("/");
  redirect("/admin/meeting-notes?status=saved");
}

async function acknowledgeForAction(formData: FormData) {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin" || user.isImpersonating) redirect("/");
  const id = String(formData.get("id") || "");
  const email = String(formData.get("email") || "");
  await acknowledgeMeetingNote(id, email);
  revalidatePath("/admin/meeting-notes");
  revalidatePath("/meeting-notes");
  revalidatePath("/");
}

const statusMessages: Record<string, { tone: "success" | "warning"; text: string }> = {
  saved: { tone: "success", text: "บันทึกการประชุมแล้ว พนักงานเห็นได้ที่หน้า /meeting-notes" },
  empty: { tone: "warning", text: "กรอกหัวข้อ วันที่ และรายละเอียดให้ครบ" }
};

export default async function AdminMeetingNotesPage({ searchParams }: { searchParams?: Promise<{ status?: string }> }) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const params = searchParams ? await searchParams : {};
  const status = params.status ? statusMessages[params.status] : undefined;

  const [notes, staff] = await Promise.all([fetchMeetingNotes().catch(() => []), listStaff().catch(() => [])]);
  const activeStaff = staff.filter((person) => person.active && (person.onRoster || person.onSchedule));

  return (
    <main className="page">
      <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ประชุมทีม</p>
          <h2>บันทึกการประชุม</h2>
          <p>บันทึกหัวข้อ วันที่ รายละเอียด แล้วติดตามว่าพนักงานคนไหนรับทราบแล้วบ้าง</p>
        </div>
      </section>

      {status ? <p className={`input-status ${status.tone}`}>{status.text}</p> : null}

      <section className="owner-ops__panel">
        <div className="section-heading">
          <p className="eyebrow">บันทึกใหม่</p>
          <h3>เพิ่มบันทึกการประชุม</h3>
        </div>
        <form action={createAction} className="performance-input-form">
          <label className="wide">
            หัวข้อ
            <input name="title" required maxLength={200} placeholder="เช่น ประชุมทีมประจำเดือน" />
          </label>
          <label>
            วันที่
            <input type="date" name="date" required defaultValue={formatWorkDate()} />
          </label>
          <label>
            เวลานัดหมาย (ถ้ามี)
            <input type="time" name="meetingTime" />
          </label>
          <label className="wide">
            รายละเอียด / สรุปผลประชุม
            <textarea name="detail" required maxLength={4000} rows={5} placeholder="สรุปเนื้อหาที่ประชุม / สิ่งที่ต้องรับทราบ / สรุปผลประชุม" />
          </label>
          <fieldset className="wide meeting-notes__staff">
            <legend>พนักงานที่ต้องเข้า (ไม่เลือกใคร = ทุกคน)</legend>
            <div className="assign-work__chips">
              {activeStaff.map((person) => (
                <label key={person.email} className="assign-work__chip">
                  <input type="checkbox" name="requiredStaffEmails" value={person.email} />
                  {person.name}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="skill-review__meta" style={{ gridColumn: "1 / -1" }}>
            ใส่เวลานัดหมาย = พนักงานที่เลือกไว้ (หรือทุกคนถ้าไม่เลือก) ต้อง clock-in ภายในเวลานี้ แม้วันนั้นไม่มีกะ ไม่งั้นหักคะแนนเหมือนมาสาย/ขาด clock-in
          </p>
          <button type="submit" className="primary-action">บันทึก</button>
        </form>
      </section>

      <section className="owner-ops__panel">
        <div className="section-heading">
          <p className="eyebrow">ทั้งหมด</p>
          <h3>{notes.length ? `${notes.length} รายการ` : "ยังไม่มีบันทึก"}</h3>
        </div>
        {notes.map((note) => {
          const requiredEmails = note.requiredStaffEmails?.length
            ? new Set(note.requiredStaffEmails.map((email) => email.toLowerCase()))
            : null;
          const required = requiredEmails
            ? activeStaff.filter((person) => requiredEmails.has(person.email.toLowerCase()))
            : activeStaff;
          const acknowledgedSet = new Set(note.acknowledgedBy.map((email) => email.toLowerCase()));
          const missing = required.filter((person) => !acknowledgedSet.has(person.email.toLowerCase()));
          const done = required.length - missing.length;
          return (
            <div className="skill-review__row" key={note.id}>
              <div className="skill-review__head">
                <strong>{note.title}</strong>
                <span className="skill-review__level">
                  {thaiDate(note.date)}
                  {note.meetingTime ? ` เวลา ${note.meetingTime} น. (นัดหมาย)` : ""}
                </span>
              </div>
              <p className="skill-review__criteria">{note.detail}</p>
              {requiredEmails ? (
                <small className="skill-review__meta">เฉพาะ: {required.map((person) => person.name).join(", ")}</small>
              ) : null}
              <small className="skill-review__meta">
                รับทราบแล้ว {done}/{required.length} คน
              </small>
              {missing.length ? (
                <div className="skill-review__inline">
                  <small className="skill-review__meta">ยังไม่รับทราบ:</small>
                  {missing.map((person) => (
                    <form action={acknowledgeForAction} key={person.email}>
                      <input type="hidden" name="id" value={note.id} />
                      <input type="hidden" name="email" value={person.email} />
                      <button type="submit" title="กดเมื่อพนักงานแจ้งด้วยปากว่ารับทราบแล้ว แต่ยังไม่ได้กดเอง">
                        {person.name} · รับทราบแทน
                      </button>
                    </form>
                  ))}
                </div>
              ) : required.length ? (
                <p className="input-status success">{requiredEmails ? "รับทราบครบทุกคนที่เลือกแล้ว" : "รับทราบครบทุกคนแล้ว"}</p>
              ) : null}
            </div>
          );
        })}
      </section>
    </main>
  );
}
