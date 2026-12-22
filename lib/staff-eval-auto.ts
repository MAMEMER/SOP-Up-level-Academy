// ส่วน ก "ผลงานจากระบบ" ของแบบประเมิน — ระบบนับเองจากข้อมูลใน SOP แล้วเลือกช่องให้ (แชมป์สั่ง 22 ธ.ค. 69).
// ไฟล์นี้เป็น logic ล้วน: รับตัวเลขที่ดึงมาแล้ว → คืนช่องที่ตรง + คำอธิบายว่านับจากอะไร. ผู้ประเมินยังกดแก้ทับได้.
import type { DeductionRecord } from "./performance-score.ts";

export type AutoAnswer = {
  /** index ช่อง (0 = ดีสุด) · "na" = เดือนนี้ไม่มีงานนี้ · null = ระบบยังนับข้อนี้เองไม่ได้ */
  value: number | "na" | null;
  /** นับได้เท่าไร จากอะไร */
  detail: string;
  /** หน้าต้นทางของตัวเลข */
  href: string;
  /** รายการที่ทำให้เสียคะแนน (วันที่ / เรื่อง) */
  lines: string[];
};

export type AutoSystemAnswers = Record<string, AutoAnswer>;

export type AutoInput = {
  /** มีกะในเดือนนั้นไหม — ไม่มี = ไม่นับอะไรเลย */
  hasShift: boolean;
  /** รายการหักหมวดเข้างานจากระบบ KPI (สาย / ไม่ลงเวลา) */
  attendance: Pick<DeductionRecord, "detail" | "count">[];
  checklist: { submittedTopics: number; submittedDays: number; lateTopics: number; missingDays: number; lines: string[] };
  /** ผลนับสต็อกที่เจ้าของลงไว้ — bad = ไม่ได้นับ / นับช้า / ส่วนต่างหาสาเหตุไม่ได้ */
  stock: { total: number; bad: string[] };
  /** งานที่มอบหมายที่ตรวจแล้วในเดือนนั้น */
  work: { total: number; late: string[] };
  /** เรื่องร้องเรียนที่หัวหน้าบันทึก · praise = ได้ดอกไม้ / คำชมในเดือนนั้น (null = โหลดไม่ได้) */
  service: { complaints: { severe: boolean; note: string; count: number }[]; praise: boolean | null };
};

const pctIndex = (pct: number) => (pct >= 98 ? 0 : pct >= 95 ? 1 : pct >= 90 ? 2 : pct >= 80 ? 3 : 4);
const onTimeIndex = (pct: number) => (pct >= 100 ? 0 : pct >= 90 ? 1 : pct >= 80 ? 2 : pct >= 60 ? 3 : 4);
const round = (n: number) => Math.round(n);

export function autoSystemAnswers(input: AutoInput): AutoSystemAnswers {
  const manual = (href: string, detail = "ข้อนี้ระบบยังนับเองไม่ได้ ต้องกดเอง"): AutoAnswer => ({ value: null, detail, href, lines: [] });
  if (!input.hasShift) {
    const none = "ยังไม่มีกะที่ผ่านมาแล้วในเดือนนี้ ระบบจึงยังไม่มีตัวเลขให้นับ";
    return {
      att: manual("/admin/schedule", none), chk: manual("/admin/schedule", none), stock: manual("/admin/stock-check", none),
      work: manual("/admin/task-review", none), svc: manual("/admin/performance-score", none), online: manual("/orders"), event: manual("/weekly-task")
    };
  }

  const lateTimes = input.attendance.reduce((sum, d) => sum + (d.count ?? 1), 0);
  const att: AutoAnswer = {
    value: lateTimes === 0 ? 0 : lateTimes === 1 ? 1 : lateTimes <= 3 ? 2 : lateTimes <= 5 ? 3 : 4,
    detail: lateTimes ? `สายหรือไม่ลงเวลา ${lateTimes} ครั้ง` : "ไม่สาย ลงเวลาครบทุกกะ",
    href: "/admin/performance-score",
    lines: input.attendance.map((d) => d.detail)
  };

  const c = input.checklist;
  const perDay = c.submittedDays ? c.submittedTopics / c.submittedDays : 0;
  const totalTopics = c.submittedTopics + c.missingDays * perDay;
  let chk: AutoAnswer;
  if (!totalTopics) {
    chk = c.missingDays
      ? { value: 4, detail: `ไม่ส่งเช็คลิสต์เลย ${c.missingDays} วันที่เข้ากะ`, href: "/admin/performance-score", lines: c.lines }
      : manual("/admin/performance-score", "เดือนนี้ยังไม่มีเช็คลิสต์ที่ต้องส่ง");
  } else {
    const pct = round(((c.submittedTopics - c.lateTopics) / totalTopics) * 100);
    chk = {
      value: pctIndex(pct),
      detail: `ส่งครบและตรงเวลา ${pct}% · ส่ง ${c.submittedTopics} หัวข้อ ช้า ${c.lateTopics} หัวข้อ · ขาดทั้งวัน ${c.missingDays} วัน`,
      href: "/admin/performance-score",
      lines: c.lines
    };
  }

  const stock: AutoAnswer = input.stock.total === 0
    ? { value: "na", detail: "เดือนนี้ไม่มีผลนับสต็อกของคนนี้", href: "/admin/stock-check", lines: [] }
    : { value: Math.min(4, input.stock.bad.length), detail: `นับ ${input.stock.total} รอบ มีปัญหา ${input.stock.bad.length} รอบ`, href: "/admin/stock-check", lines: input.stock.bad };

  let work: AutoAnswer;
  if (input.work.total === 0) work = { value: "na", detail: "เดือนนี้ไม่มีงานมอบหมายที่ตรวจแล้ว", href: "/admin/task-review", lines: [] };
  else {
    const pct = round(((input.work.total - input.work.late.length) / input.work.total) * 100);
    work = { value: onTimeIndex(pct), detail: `เสร็จทันกำหนด ${pct}% · ${input.work.total - input.work.late.length} จาก ${input.work.total} งานที่ตรวจแล้ว`, href: "/admin/task-review", lines: input.work.late };
  }

  const complaints = input.service.complaints.reduce((sum, x) => sum + Math.max(1, x.count), 0);
  const severe = input.service.complaints.some((x) => x.severe);
  const svcLines = input.service.complaints.map((x) => x.note).filter(Boolean);
  let svc: AutoAnswer;
  if (complaints === 0) {
    svc = input.service.praise === null
      ? { value: 1, detail: "ไม่มีเรื่องร้องเรียน · โหลดข้อมูลดอกไม้ไม่ได้ จึงยังไม่นับคำชม", href: "/flowers", lines: [] }
      : { value: input.service.praise ? 0 : 1, detail: input.service.praise ? "ไม่มีเรื่องร้องเรียน และได้ดอกไม้จากลูกค้า" : "ไม่มีเรื่องร้องเรียน · ยังไม่ได้ดอกไม้เดือนนี้", href: "/flowers", lines: [] };
  } else if (complaints === 1) {
    svc = { value: severe ? 3 : 2, detail: severe ? "ร้องเรียน 1 เรื่อง ซ้ำหรือรุนแรง" : "ร้องเรียน 1 เรื่อง แก้ได้ทันที", href: "/admin/performance-score", lines: svcLines };
  } else {
    svc = { value: 4, detail: `ร้องเรียน ${complaints} เรื่อง`, href: "/admin/performance-score", lines: svcLines };
  }

  return { att, chk, stock, work, svc, online: manual("/orders"), event: manual("/weekly-task") };
}

export type AutoMarks = Record<string, number | "na">;

/**
 * ใส่ค่าที่ระบบนับลงช่องที่ยังว่าง — ช่องที่ผู้ประเมินกดเองไม่แตะ.
 * marks = ช่องที่ระบบเคยเติมให้ (และค่าที่เติม): ถ้าช่องนั้นยังเป็นค่าเดิมอยู่ แปลว่ายังไม่มีใครกดทับ
 * จึงตามตัวเลขล่าสุดของระบบได้ (เช่น ต้นเดือนสาย 0 ครั้ง ปลายเดือนสาย 2 ครั้ง).
 */
export function fillEmptySystem<T extends Record<string, number | "na" | null | undefined>>(
  current: T,
  auto: AutoSystemAnswers | null,
  ids: string[],
  marks: AutoMarks = {}
): { next: T; filled: number; marks: AutoMarks } {
  if (!auto) return { next: current, filled: 0, marks };
  const next: Record<string, number | "na" | null | undefined> = { ...current };
  const nextMarks: AutoMarks = { ...marks };
  let filled = 0;
  for (const id of ids) {
    const value = auto[id]?.value;
    if (value == null) continue;
    const untouched = next[id] != null && marks[id] === next[id];
    if (next[id] == null || (untouched && next[id] !== value)) {
      next[id] = value;
      nextMarks[id] = value;
      filled += 1;
    }
  }
  return { next: next as T, filled, marks: nextMarks };
}
