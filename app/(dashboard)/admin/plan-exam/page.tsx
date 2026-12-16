import Link from "next/link";
import { redirect } from "next/navigation";
import { canWrite, requireUser } from "../../../../lib/auth.ts";
import { displayNameFor, employeeDirectory } from "../../../../lib/employee-directory.ts";
import { getPlanAnswer, listPlanAnswers, savePlanAnswer } from "../../../../lib/plan-exam-store.ts";
import { EMPTY_PLAN_EXAM, sanitizePlanSubmission, type PlanAnswerRecord } from "../../../../lib/plan-exam.ts";
import { hasStoreHubCreds } from "../../../../lib/storehub-api.ts";
import { fetchPlanExam, fetchStockNow } from "../../../../lib/plan-exam-server.ts";
import { branchConfigs } from "../../../../lib/store-config.ts";
import { PlanExamView } from "../../../../components/PlanExamView.tsx";

// โจทย์สอบสกิล "วางแผนสินค้าและตัวเลข" จากยอดขาย + สต็อกจริงของสาขาใน StoreHub · เปิดหน้า = ดึงตัวเลขของวันนั้น

export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<{ branch?: string; saved?: string }> };

export type SavePlanResult = { ok: true; record: PlanAnswerRecord } | { ok: false; error: string };

async function savePlanAction(staffCode: string, branch: string, payload: string, id?: string): Promise<SavePlanResult> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น บันทึกไม่ได้" };
  if (!employeeDirectory.some((e) => e.code === staffCode)) return { ok: false, error: "เลือกพนักงานก่อน" };
  if (!branchConfigs.some((b) => b.key === branch)) return { ok: false, error: "ไม่พบสาขา" };
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  }
  const clean = sanitizePlanSubmission(raw);
  if (!clean) return { ok: false, error: "ข้อมูลโจทย์ไม่ครบ" };
  try {
    const record = await savePlanAnswer({ staffCode, branch, exam: clean.exam, answers: clean.answers, by: user.actualName || user.actualEmail }, typeof id === "string" && id ? id : undefined);
    return { ok: true, record };
  } catch {
    return { ok: false, error: "บันทึกไม่สำเร็จ ลองอีกครั้ง" };
  }
}

export type AssignResult = { ok: true; names: string[] } | { ok: false; error: string };

/** มอบโจทย์ — ยังไม่มีตัวโจทย์: น้องเปิดแล้วเลือกสาขาที่สอบอยู่ก่อน ระบบค่อยสุ่มสินค้าจากสาขานั้น (แต่ละคนไม่ซ้ำกัน) */
async function assignPlanAction(staffCodes: string[], dueAt?: string): Promise<AssignResult> {
  "use server";
  const user = await requireUser();
  if (user.role !== "admin") return { ok: false, error: "เฉพาะแอดมิน" };
  if (!canWrite(user)) return { ok: false, error: "กำลังดูในมุมคนอื่น มอบโจทย์ไม่ได้" };
  const codes = [...new Set(Array.isArray(staffCodes) ? staffCodes : [])].filter((c) => employeeDirectory.some((e) => e.code === c)).slice(0, 40);
  if (!codes.length) return { ok: false, error: "เลือกพนักงานก่อน" };
  const dueMs = typeof dueAt === "string" && dueAt ? Date.parse(dueAt) : NaN;
  if (dueAt && (Number.isNaN(dueMs) || dueMs < Date.now())) return { ok: false, error: "กำหนดส่งต้องเป็นเวลาในอนาคต" };
  const due = Number.isNaN(dueMs) ? undefined : new Date(dueMs).toISOString();
  const names: string[] = [];
  try {
    for (const code of codes) {
      await savePlanAnswer({ staffCode: code, branch: "", exam: EMPTY_PLAN_EXAM, answers: {}, by: user.actualName || user.actualEmail, status: "assigned", ...(due ? { dueAt: due } : {}) });
      names.push(displayNameFor(code));
    }
  } catch {
    return names.length ? { ok: true, names } : { ok: false, error: "มอบโจทย์ไม่สำเร็จ ลองอีกครั้ง" };
  }
  return { ok: true, names };
}

const STATUS_LABEL = { assigned: "รอน้องทำ", submitted: "น้องส่งแล้ว" } as const;

export default async function PlanExamPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const params = searchParams ? await searchParams : {};
  const branches = branchConfigs.filter((b) => b.storeHubStoreId).map((b) => ({ key: b.key, name: b.shortName, storeId: b.storeHubStoreId as string }));
  const branch = branches.find((b) => b.key === params.branch) || branches[0];

  const staff = employeeDirectory.map((e) => ({ code: e.code, name: displayNameFor(e.code) }));
  const recent = await listPlanAnswers().catch(() => []);
  const saved = params.saved ? await getPlanAnswer(params.saved).catch(() => null) : null;
  // ตรวจคำตอบ: ดูสต็อกในระบบของสาขาตอนนี้ด้วย (real time)
  const savedStore = saved ? branchConfigs.find((b) => b.key === saved.branch)?.storeHubStoreId : undefined;
  const stockNow = saved && savedStore && hasStoreHubCreds() ? await fetchStockNow(savedStore, saved.exam.count.map((c) => c.id)).catch(() => null) : null;

  let exam: Awaited<ReturnType<typeof fetchPlanExam>> | null = saved ? saved.exam : null;
  let error = "";
  if (saved) {
    /* เปิดคำตอบที่บันทึกไว้ — ใช้โจทย์ ณ วันสอบ ไม่ดึงใหม่ */
  } else if (!hasStoreHubCreds()) error = "ยังไม่ได้ตั้งค่า StoreHub";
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
      {saved ? <Link href="/admin/plan-exam" className="plan-exam__new">ทำโจทย์ใหม่จากข้อมูลวันนี้</Link> : null}
      <nav className="plan-exam__branches" aria-label="เลือกสาขา" hidden={Boolean(saved)}>
        {branches.map((b) => (
          <Link key={b.key} href={`/admin/plan-exam?branch=${b.key}`} aria-current={b.key === branch.key ? "page" : undefined}>สาขา{b.name}</Link>
        ))}
      </nav>
      {params.saved && !saved ? <p className="plan-exam__error">ไม่พบคำตอบที่บันทึกไว้</p> : null}
      {saved && !saved.branch ? <p className="plan-exam__muted">มอบให้ {displayNameFor(saved.staffCode)} แล้ว น้องยังไม่ได้เปิดโจทย์และเลือกสาขาที่สอบ</p> : null}
      {exam && !(saved && !saved.branch) ? (
        <PlanExamView
          key={saved?.id || `live-${branch.key}`}
          exam={exam}
          branchKey={saved?.branch || branch.key}
          branchName={branches.find((b) => b.key === (saved?.branch || branch.key))?.name || branch.name}
          staff={staff}
          saved={saved}
          canSave={canWrite(user)}
          save={savePlanAction}
          assign={assignPlanAction}
          stockNow={stockNow}
        />
      ) : (
        <p className="plan-exam__error">{error}</p>
      )}
      <section className="plan-exam__saved">
        <h3>คำตอบที่บันทึกไว้</h3>
        {!recent.length ? (
          <p className="plan-exam__muted">ยังไม่มี</p>
        ) : (
          <ul>
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/plan-exam?saved=${r.id}`} aria-current={r.id === saved?.id ? "page" : undefined}>
                  <b>{displayNameFor(r.staffCode)} · {r.status ? STATUS_LABEL[r.status] : "คุมสอบเอง"}</b>
                  <span>{r.branch ? `สาขา${branches.find((b) => b.key === r.branch)?.name || r.branch}` : "ยังไม่เลือกสาขา"} · มอบ/สอบ {new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(r.createdAt))} · ตอบ {Object.keys(r.answers).length}/{r.exam.order.length + r.exam.count.length} ข้อ · คุมสอบ {r.by}{r.dueAt && r.status === "assigned" ? ` · ส่งได้ถึง ${new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(r.dueAt))}` : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
