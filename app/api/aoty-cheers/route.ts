import { NextResponse } from "next/server";
import { actor, db, isAdmin } from "../../../lib/api-firestore.ts";
import { hasAdminCredentials } from "../../../lib/firebase-admin.ts";
import { employeeDirectory } from "../../../lib/employee-directory.ts";
import {
  AOTY_CHEERS_COLLECTION,
  AOTY_CHEERS_RELEASE_AT,
  AOTY_CONFIG_COLLECTION,
  AOTY_POLL_ID,
  DEFAULT_AOTY_CANDIDATES,
  candidateIdForStaff,
  cheersReleased,
  sortCheers,
  toCheerView,
  type AotyCandidateRef
} from "../../../lib/aoty-cheers.ts";

// คำชมจากงานโหวต Admin of the Year — อ่านอย่างเดียว.
//  - ก่อน 19:00 น. 19 ธ.ค. 2026: ล็อกทุกคน (ส่งกลับแค่ locked + เวลาเปิด ไม่มีข้อความ ไม่มีจำนวน)
//  - หลังจากนั้น: พนักงานเห็นของตัวเองพร้อมชื่อผู้เขียน · หัวหน้าเลือกดูรายคนได้
// ไม่มี endpoint เขียน และไม่แตะคะแนน KPI.

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : "");

async function candidates(): Promise<AotyCandidateRef[]> {
  try {
    const snap = await db().collection(AOTY_CONFIG_COLLECTION).doc(AOTY_POLL_ID).get();
    const list = (snap.data() as { candidates?: AotyCandidateRef[] } | undefined)?.candidates;
    if (Array.isArray(list) && list.length) return list.map((c) => ({ id: str(c.id), name: str(c.name), email: str(c.email) || undefined }));
  } catch {
    // ใช้รายชื่อสำรองด้านล่าง
  }
  return DEFAULT_AOTY_CANDIDATES;
}

export async function GET(request: Request) {
  const { user, staffCode } = await actor();
  const requested = str(new URL(request.url).searchParams.get("staffCode")).trim();
  const admin = isAdmin(user);
  const target = admin ? requested || staffCode : staffCode;
  const base = { releaseAt: AOTY_CHEERS_RELEASE_AT };
  if (!target || !hasAdminCredentials()) return NextResponse.json({ ...base, candidate: false, locked: false, cheers: [] });

  try {
    const entry = employeeDirectory.find((e) => e.code === target);
    const candidateId = candidateIdForStaff(await candidates(), { code: target, email: entry?.email, displayName: entry?.displayName });
    if (!candidateId) return NextResponse.json({ ...base, candidate: false, locked: false, cheers: [] });
    if (!cheersReleased()) return NextResponse.json({ ...base, candidate: true, locked: true, cheers: [] });

    const snap = await db()
      .collection(AOTY_CHEERS_COLLECTION)
      .where("pollId", "==", AOTY_POLL_ID)
      .where("candidateId", "==", candidateId)
      .get();
    const cheers = sortCheers(snap.docs.map((doc) => toCheerView(doc.id, doc.data() as Record<string, unknown>)));
    return NextResponse.json({ ...base, candidate: true, locked: false, cheers });
  } catch (error) {
    return NextResponse.json({ error: "read_failed", detail: String(error) }, { status: 500 });
  }
}
