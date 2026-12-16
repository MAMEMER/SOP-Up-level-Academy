import Link from "next/link";
import { canWrite, requireUser } from "../../../lib/auth.ts";
import { employeeCodeForEmail } from "../../../lib/employee-directory.ts";
import { getPlanAnswer, listPlanAnswersFor, staffSavePlanAnswers, staffStartPlan } from "../../../lib/plan-exam-store.ts";
import { fetchPlanExam, fetchStockNow } from "../../../lib/plan-exam-server.ts";
import { sanitizeStaffAnswers, toStaffPlan } from "../../../lib/plan-exam.ts";
import { branchConfigs } from "../../../lib/store-config.ts";
import { PlanBranchPicker, StaffPlanExam } from "../../../components/StaffPlanExam.tsx";

// โจทย์วางแผนสินค้าที่แอดมินมอบให้ — พนักงานทำเองบนมือถือ บันทึกอัตโนมัติ กดส่งเอง.
// เซิร์ฟเวอร์ส่งเฉพาะโจทย์ (toStaffPlan) ไม่ส่งเฉลย และจำนวนในระบบของโจทย์นับของ.

export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<{ id?: string }> };
export type StaffPlanSaveResult = { ok: true; savedAt: string; submitted: boolean } | { ok: false; error: string };

async function staffSaveAction(id: string, payload: string, submit: boolean): Promise<StaffPlanSaveResult> {
  "use server";
  const user = await requireUser();
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น ทำแทนไม่ได้" };
  const code = employeeCodeForEmail(user.email);
  if (!code) return { ok: false, error: "บัญชีนี้ยังไม่ผูกกับรายชื่อพนักงาน แจ้งแอดมิน" };
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  // กดส่ง = เก็บสต็อกในระบบของสาขาตอนนั้นไว้เป็นเฉลยโจทย์นับของ
  let stockAtSubmit: Record<string, number | null> | undefined;
  if (submit === true) {
    const rec = await getPlanAnswer(String(id)).catch(() => null);
    const storeId = rec && rec.staffCode === code ? branchConfigs.find((b) => b.key === rec.branch)?.storeHubStoreId : undefined;
    if (rec && storeId) stockAtSubmit = await fetchStockNow(storeId, rec.exam.count.map((c) => c.id)).catch(() => undefined);
  }
  try {
    const res = await staffSavePlanAnswers(String(id), code, (rec) => ({ answers: sanitizeStaffAnswers(raw, rec.exam), submit: submit === true, stockAtSubmit }));
    if (res === "not-found") return { ok: false, error: "ไม่พบโจทย์นี้" };
    if (res === "locked") return { ok: false, error: "ส่งคำตอบไปแล้ว แก้ไม่ได้" };
    if (res === "late") return { ok: false, error: "เลยกำหนดส่งแล้ว แก้หรือส่งไม่ได้ แจ้งหัวหน้า" };
    return { ok: true, savedAt: res.savedAt, submitted: res.status === "submitted" };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

export type StartResult = { ok: true } | { ok: false; error: string };

/** น้องกดว่าสอบอยู่สาขาไหน → ดึงตัวเลขสาขานั้นตอนนี้ แล้วสุ่มสินค้าเฉพาะของน้องคนนี้ */
async function startAction(id: string, branch: string): Promise<StartResult> {
  "use server";
  const user = await requireUser();
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น ทำแทนไม่ได้" };
  const code = employeeCodeForEmail(user.email);
  if (!code) return { ok: false, error: "บัญชีนี้ยังไม่ผูกกับรายชื่อพนักงาน แจ้งแอดมิน" };
  const b = branchConfigs.find((x) => x.key === branch && x.storeHubStoreId);
  if (!b?.storeHubStoreId) return { ok: false, error: "เลือกสาขาก่อน" };
  try {
    const exam = await fetchPlanExam(b.storeHubStoreId, `${code}:${id}`);
    const res = await staffStartPlan(String(id), code, b.key, exam);
    if (res === "not-found") return { ok: false, error: "ไม่พบโจทย์นี้" };
    if (res === "late") return { ok: false, error: "เลยกำหนดส่งแล้ว เริ่มทำไม่ได้ แจ้งหัวหน้า" };
    return { ok: true };
  } catch {
    return { ok: false, error: "ดึงข้อมูลจาก StoreHub ไม่สำเร็จ ลองอีกครั้ง" };
  }
}

const thai = (iso: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

export default async function MyPlanExamPage({ searchParams }: PageProps) {
  const user = await requireUser();
  const params = searchParams ? await searchParams : {};
  const code = employeeCodeForEmail(user.email);
  const list = code ? await listPlanAnswersFor(code).catch(() => []) : [];
  const open = params.id ? list.find((r) => r.id === params.id) : list.find((r) => r.status === "assigned");
  const branchName = (key: string) => branchConfigs.find((b) => b.key === key)?.shortName || key;

  return (
    <main className="page plan-exam">
      <Link href="/" className="back-link">← กลับหน้าหลัก</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">สกิล วางแผนสินค้าและตัวเลข</p>
          <h2>โจทย์วางแผนสินค้า</h2>
          <p>ใช้ตัวเลขจริงของสาขา โจทย์ 1 บอกว่าจะสั่งของกี่ชิ้นพร้อมเหตุผล โจทย์ 2 เดินไปนับของจริงในร้าน คำตอบบันทึกให้อัตโนมัติ ทำเสร็จแล้วกดส่ง</p>
        </div>
      </section>
      {!code ? <p className="plan-exam__error">บัญชีนี้ยังไม่ผูกกับรายชื่อพนักงาน แจ้งแอดมิน</p> : null}
      {code && !list.length ? <p className="plan-exam__muted">ยังไม่มีโจทย์ที่มอบให้</p> : null}
      {open?.dueAt && open.status === "assigned" ? <p className="plan-exam__due">ส่งได้ถึง {thai(open.dueAt)} น.</p> : null}
      {open && !open.branch ? (
        <PlanBranchPicker id={open.id} branches={branchConfigs.filter((b) => b.storeHubStoreId).map((b) => ({ key: b.key, name: b.shortName }))} start={startAction} />
      ) : null}
      {open && open.branch ? (
        <StaffPlanExam
          key={open.id}
          id={open.id}
          exam={toStaffPlan(open.exam)}
          branchName={branchName(open.branch)}
          initialAnswers={open.answers}
          submitted={open.status === "submitted"}
          canSave={canWrite(user)}
          save={staffSaveAction}
        />
      ) : null}
      {list.length ? (
        <section className="plan-exam__saved">
          <h3>โจทย์ของฉัน</h3>
          <ul>
            {list.map((r) => (
              <li key={r.id}>
                <Link href={`/my-plan-exam?id=${r.id}`} aria-current={r.id === open?.id ? "page" : undefined}>
                  <b>{r.status === "submitted" ? "ส่งแล้ว" : r.branch ? "ยังไม่ส่ง" : "ยังไม่เริ่ม"}{r.branch ? ` · สาขา${branchName(r.branch)}` : ""}</b>
                  <span>{r.dueAt && r.status === "assigned" ? `ส่งได้ถึง ${thai(r.dueAt)} · ` : ""}มอบให้เมื่อ {thai(r.createdAt)}{r.submittedAt ? ` · ส่งเมื่อ ${thai(r.submittedAt)}` : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
