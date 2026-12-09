// หน้าตรวจงานของเจ้าของ: งาน "ทักลูกค้า Gold+ ขอรูป" — อ่านอย่างเดียว.
// รวมรายชื่อ (project.targets) กับสถานะรายคน (sop_work_targets) เป็นแถวเดียวต่อลูกค้า
// โดย "ไม่ส่งเบอร์โทรออกจากเซิร์ฟเวอร์เลย" — key ของรายชื่อคือเบอร์ จึงตัดทิ้งทั้ง key และ phone.

import {
  TARGET_STATUS_LABEL,
  effectiveStatus,
  summarizeTargets,
  type TargetRecord,
  type TargetStatus,
  type WorkTarget
} from "./work-targets.ts";

export const GOLD_PHOTO_REVIEW_PATH = "/admin/task-review/gold-photos";

/** งาน Gold+ ที่ยังเปิดอยู่ (ชื่อมี "Gold+") ถ้ามีหลายงาน เอางานที่สร้างล่าสุด */
export function pickGoldPhotoProject<T extends { title?: string; status?: string; createdAt?: string; targets?: unknown[] }>(
  projects: T[]
): T | null {
  const hits = (projects || []).filter(
    (p) => /gold\+/i.test(p.title || "") && p.status !== "cancelled" && (p.targets?.length || 0) > 0
  );
  hits.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  return hits[0] || null;
}

export type ReviewRow = {
  /** ลำดับในรายชื่อ ใช้เป็น key ของ React แทนเบอร์ */
  index: number;
  name: string;
  rank: string;
  status: TargetStatus;
  statusLabel: string;
  /** ชื่อแอดมินที่บันทึกล่าสุด (ว่าง = ยังไม่มีใครบันทึก) */
  admin: string;
  at: string;
  images: string[];
  note: string;
};

const PHONE_LIKE = /(?:\+?66|0)[\d\s-]{7,}\d/g;

/** กันเบอร์หลุดในชื่อ/แรงค์/โน้ต (เผื่อมีคนพิมพ์เบอร์ลงโน้ต) */
export function maskPhones(text: string | undefined | null): string {
  return String(text || "").replace(PHONE_LIKE, (m) => {
    const digits = m.replace(/\D/g, "");
    return digits.length >= 9 ? "xxx-xxx-" + digits.slice(-4) : m;
  });
}

export function buildReviewRows(
  targets: WorkTarget[],
  records: Record<string, TargetRecord | undefined>,
  adminName: (code: string) => string
): ReviewRow[] {
  return (targets || []).map((t, index) => {
    const r = records[t.key];
    const status = effectiveStatus(r);
    return {
      index,
      name: maskPhones(t.label) || "ลูกค้า",
      rank: maskPhones(t.sub),
      status,
      statusLabel: TARGET_STATUS_LABEL[status],
      admin: r?.by ? adminName(r.by) : "",
      at: r?.at || "",
      images: (r?.images || []).filter((u) => /^https:\/\//.test(u)),
      note: maskPhones(r?.note)
    };
  });
}

export function reviewSummary(targets: WorkTarget[], records: Record<string, TargetRecord | undefined>) {
  const s = summarizeTargets(targets || [], records);
  return {
    total: s.total,
    got: s.counts.got,
    contacted: s.counts.contacted,
    declined: s.counts.declined,
    todo: s.counts.todo
  };
}

export function thaiDateTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Bangkok"
  }).format(d);
}
