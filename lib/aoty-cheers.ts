// คำชมจากงานโหวต Admin of the Year 2026 — ลูกค้าเขียนถึงแอดมินจากเว็บกิลด์ (/vote)
// เก็บที่ collection `aoty_cheers` ของ Firebase project เดียวกัน.
//
// แชมป์สั่ง 19 ธ.ค. 2026: หนึ่งทุ่มของคืนงานเลี้ยง ให้แต่ละคนเปิดอ่านใน SOP ได้เลย
// ว่าใครเขียนมาให้ว่าอย่างไร — **มีชื่อผู้เขียน** (ต่างจาก "เสียงจากสมาชิก" ที่ตัดชื่อทิ้ง).
// ก่อนเวลานั้นไม่มีใครอ่านผ่าน SOP ได้ ทั้งพนักงานและหัวหน้า. ไม่ผูกกับคะแนน KPI.

export const AOTY_POLL_ID = "2026";
export const AOTY_CHEERS_COLLECTION = "aoty_cheers";
export const AOTY_CONFIG_COLLECTION = "aoty_config";

/** เสาร์ 19 ธ.ค. 2026 19:00 น. เวลาไทย */
export const AOTY_CHEERS_RELEASE_AT = Date.UTC(2026, 11, 19, 12, 0, 0);

export type AotyCandidateRef = { id: string; name: string; email?: string };

/** รายชื่อสำรองเมื่อยังไม่มี doc config ใน Firestore — ตรงกับค่าเริ่มต้นฝั่งเว็บกิลด์ */
export const DEFAULT_AOTY_CANDIDATES: AotyCandidateRef[] = [
  { id: "boom", name: "Boom", email: "boomboom08755@gmail.com" },
  { id: "leo", name: "Leo", email: "nuslove2560@gmail.com" },
  { id: "kongh", name: "Kongh", email: "thanakornjoeblack@gmail.com" },
  { id: "non", name: "Non", email: "waranon4work@gmail.com" },
  { id: "pee", name: "Pee", email: "wipop.tho@gmail.com" }
];

export type AotyCheerView = {
  id: string;
  /** ชื่อในกิลด์ของผู้เขียน */
  from: string;
  rank: string | null;
  text: string;
  createdAt: number | null;
};

export function cheersReleased(now: number = Date.now()): boolean {
  return now >= AOTY_CHEERS_RELEASE_AT;
}

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

/**
 * หา candidate id ของพนักงานคนหนึ่ง: เทียบอีเมลก่อน (แม่นสุด) แล้วค่อยเทียบชื่อ/รหัส.
 * คืน null เมื่อคนนี้ไม่ได้อยู่ในรายชื่อโหวต.
 */
export function candidateIdForStaff(
  candidates: AotyCandidateRef[],
  staff: { code: string; email?: string | null; displayName?: string | null }
): string | null {
  const email = norm(staff.email);
  if (email) {
    const byEmail = candidates.find((c) => norm(c.email) === email);
    if (byEmail) return byEmail.id;
  }
  const names = [norm(staff.code), norm(staff.displayName)].filter(Boolean);
  const byName = candidates.find((c) => names.includes(norm(c.name)) || names.includes(norm(c.id)));
  return byName ? byName.id : null;
}

/** แปลง doc ดิบเป็นของที่ส่งให้หน้าเว็บ — ตัด uid / รูป / ฟิลด์อื่นทิ้ง เหลือชื่อ แรงก์ ข้อความ เวลา */
export function toCheerView(id: string, data: Record<string, unknown>): AotyCheerView {
  const created = data.createdAt as { toMillis?: () => number } | number | null | undefined;
  const createdAt =
    typeof created === "number" ? created : created && typeof created.toMillis === "function" ? created.toMillis() : null;
  return {
    id,
    from: String(data.codename || "สมาชิก"),
    rank: typeof data.rank === "string" && data.rank ? data.rank : null,
    text: String(data.text || ""),
    createdAt
  };
}

export function sortCheers(rows: AotyCheerView[]): AotyCheerView[] {
  return [...rows].filter((r) => r.text.trim()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function cheerDateLabel(ms: number | null): string {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
}
