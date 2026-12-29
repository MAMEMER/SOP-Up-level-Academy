import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { KpiDraftForm } from "../../../../components/KpiDraftForm.tsx";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { isPeriod } from "../../../../lib/peer-review.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { workBranchFor } from "../../../../lib/delivery-tasks-server.ts";
import { formatWorkDate } from "../../../../lib/workflow-records.ts";
import { teachTargetForShifts } from "../../../../lib/kpi-v2-person-numbers.ts";
import { loadShiftCounts } from "../../../../lib/kpi-v2-person-server.ts";
import { deleteTeachLog, getPersonTargets, getTeachLogs, saveTeachLogs, TEACH_GAMES, type TeachLog } from "../../../../lib/kpi-v2-person-store.ts";

export const dynamic = "force-dynamic";

async function owner() {
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) redirect("/admin");
  return user;
}
const bangkokDay = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(0, 10);
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00+07:00`)) && bangkokDay(new Date(`${value}T12:00:00+07:00`).toISOString()) === value;
const whole = (value: FormDataEntryValue | null, min: number, max: number) => { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

async function add(form: FormData) {
  "use server";
  const user = await owner();
  const staffCode = String(form.get("staffCode") || "");
  const date = String(form.get("date") || "");
  const game = String(form.get("game") || "");
  const times = whole(form.get("times"), 1, 20);
  const customers = whole(form.get("customers"), 1, 20);
  const note = String(form.get("note") || "").trim();
  const back = `/admin/teach-log?period=${isDay(date) ? date.slice(0, 7) : formatWorkDate().slice(0, 7)}`;
  const staff = await listStaff();
  if (!staff.some((person) => person.code && person.code === staffCode) || !isDay(date) || date > formatWorkDate() || !TEACH_GAMES.some((item) => item === game) || times === null || customers === null || note.length > 300) redirect(`${back}&status=invalid`);
  try {
    const branch = await workBranchFor(staffCode, date);
    const base = new Date(`${date}T12:00:00+07:00`).getTime();
    const records: TeachLog[] = Array.from({ length: times! }, (_, i) => ({ id: randomUUID(), staffCode, branch, game, customers: customers!, note, createdAt: new Date(base + i * 1000).toISOString(), enteredBy: user.actualEmail || "owner" }));
    await saveTeachLogs(records);
  } catch { redirect(`${back}&status=error`); }
  redirect(`${back}&status=saved`);
}

async function remove(form: FormData) {
  "use server";
  await owner();
  const id = String(form.get("id") || "");
  const period = String(form.get("period") || "");
  const back = `/admin/teach-log?period=${isPeriod(period) ? period : formatWorkDate().slice(0, 7)}`;
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect(`${back}&status=error`);
  try { await deleteTeachLog(id); } catch { redirect(`${back}&status=error`); }
  redirect(`${back}&status=deleted`);
}

export default async function AdminTeachLog({ searchParams }: { searchParams: Promise<{ period?: string; status?: string }> }) {
  await owner();
  const params = await searchParams;
  const today = formatWorkDate();
  const period = isPeriod(params.period) ? params.period : today.slice(0, 7);
  const [staff, logs, targets, shifts] = await Promise.all([listStaff(), getTeachLogs(period).catch(() => null), getPersonTargets(period).catch(() => ({} as Awaited<ReturnType<typeof getPersonTargets>>)), loadShiftCounts(period).catch(() => undefined)]);
  const people = staff.filter((person) => person.code && person.onRoster && person.active !== false);
  const codes = [...new Set([...people.map((person) => person.code), ...(logs || []).map((log) => log.staffCode)])];
  const nameOf = (code: string) => staff.find((person) => person.code === code)?.name || code;
  const messages: Record<string, string> = { saved: "บันทึกแล้ว", deleted: "ลบรายการแล้ว", error: "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง", invalid: "กรุณาตรวจสอบข้อมูล (วันที่ต้องไม่เกินวันนี้)" };
  const defaultDate = period === today.slice(0, 7) ? today : `${period}-01`;
  return (
    <main className="page skill-review kpi-person-page">
      <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
      <section className="board-hero">
        <div><h2>สรุปการสอนเกม</h2><p>เป้าปรับตามสัดส่วนกะที่เข้าเสนาเฟสท์ เจ้าของใส่แทนพนักงานได้ · ตอนนี้เก็บสถิติอย่างเดียว ยังไม่นับเข้าคะแนนงานขั้นสูง</p></div>
        <form className="owner-ops__date"><label>เดือน <input type="month" name="period" defaultValue={period} /></label><button>ดู</button></form>
      </section>
      {params.status && messages[params.status] ? <p className="input-status">{messages[params.status]}</p> : null}

      <KpiDraftForm storageKey="admin-teach-log" action={add} className="owner-ops__panel kpi-entry-form">
        <h3>ใส่แทนพนักงาน</h3>
        <label>พนักงาน <select name="staffCode" required defaultValue=""><option value="" disabled>เลือกพนักงาน</option>{people.map((person) => <option key={person.code} value={person.code}>{person.name}</option>)}</select></label>
        <label>วันที่สอน <input type="date" name="date" required defaultValue={defaultDate} max={today} /></label>
        <label>เกม <select name="game" required defaultValue=""><option value="" disabled>เลือกเกม</option>{TEACH_GAMES.map((game) => <option key={game}>{game}</option>)}</select></label>
        <div className="teach-admin__pair">
          <label>จำนวนครั้ง <input type="number" name="times" min="1" max="20" defaultValue="1" inputMode="numeric" required /></label>
          <label>ลูกค้าต่อครั้ง <input type="number" name="customers" min="1" max="20" defaultValue="1" inputMode="numeric" required /></label>
        </div>
        <label>หมายเหตุ (ไม่บังคับ) <textarea name="note" maxLength={300} /></label>
        <button type="submit" className="btn-cute">บันทึกสอนเกม</button>
      </KpiDraftForm>

      <section className="owner-ops__panel">
        <h3>รายคน เดือน {period}</h3>
        {logs === null ? <p>ไม่สามารถโหลดรายการได้</p> : codes.length === 0 ? <p>ยังไม่มีรายการ</p> : codes.map((code) => {
          const own = logs.filter((log) => log.staffCode === code);
          const base = targets[code]?.teachTarget;
          const shift = shifts ? shifts[code] || { total: 0, senafest: 0 } : undefined;
          const target = teachTargetForShifts(base, shift?.senafest, shift?.total);
          const customers = own.reduce((sum, log) => sum + log.customers, 0);
          return (
            <details className="teach-admin__person" key={code}>
              <summary>
                <strong>{nameOf(code)}</strong>
                <span>{own.length} ครั้ง{target === undefined ? " · ยังไม่ตั้งเป้า" : target === 0 ? " · ไม่มีเป้า" : ` จากเป้า ${target}`}{shift ? ` · เสนาเฟสท์ ${shift.senafest} จาก ${shift.total} กะ` : ""}{own.length ? ` · ลูกค้า ${customers} คน` : ""}</span>
              </summary>
              {own.length === 0 ? <p>ยังไม่มีรายการเดือนนี้</p> : own.map((log) => (
                <div className="teach-admin__log" key={log.id}>
                  <p><strong>{log.game} · {log.customers} คน</strong><small>{bangkokDay(log.createdAt)}{log.enteredBy ? " · เจ้าของใส่แทน" : ""}{log.note ? ` · ${log.note}` : ""}</small></p>
                  <form action={remove}><input type="hidden" name="id" value={log.id} /><input type="hidden" name="period" value={period} /><button type="submit">ลบ</button></form>
                </div>
              ))}
            </details>
          );
        })}
        <p className="teach-admin__links"><Link href={`/admin/kpi-v2-targets?period=${period}`}>ตั้งเป้าสอนเกมรายคน</Link><Link href={`/admin/scores?period=${period}`}>คะแนนรวมทุกคน</Link></p>
      </section>
    </main>
  );
}
