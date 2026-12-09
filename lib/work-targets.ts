// รายชื่อเป้าหมายของงานที่มอบหมาย (เช่น "ทักลูกค้า 68 คน ขอรูป") — ใครในทีมก็ติ๊กสถานะ
// + แนบรูปของแต่ละคนได้ ทุกคนเห็นตรงกันว่าใครได้รูปแล้ว ไม่ทักซ้ำ.
// รายชื่ออยู่บนตัวงาน (project.targets) · สถานะรายคนแยกเป็นเอกสารละคนใน
// sop_work_targets/{projectId}__{key} (กันเอกสารงานบวมชน 1MiB และกันคนบันทึกทับกัน)

export const WORK_TARGETS_COLLECTION = "sop_work_targets";

export type WorkTarget = {
  /** คีย์ไม่ซ้ำในงานนี้ เช่นเบอร์โทร */
  key: string;
  /** ชื่อที่โชว์ เช่น codename */
  label: string;
  /** บรรทัดรอง เช่น แรงค์ */
  sub?: string;
  /** เบอร์ติดต่อ (เฉพาะพนักงานในงานนี้เห็น) */
  phone?: string;
};

export type TargetStatus = "todo" | "contacted" | "got" | "declined";

export const TARGET_STATUSES: TargetStatus[] = ["todo", "contacted", "got", "declined"];

export const TARGET_STATUS_LABEL: Record<TargetStatus, string> = {
  todo: "ยังไม่ทัก",
  contacted: "ทักแล้ว รอตอบ",
  got: "ได้รูปแล้ว",
  declined: "ไม่สะดวก"
};

export type TargetRecord = {
  projectId: string;
  key: string;
  status: TargetStatus;
  images: string[];
  note?: string;
  /** staff code หรืออีเมล ของคนที่บันทึกล่าสุด */
  by: string;
  at: string;
};

export function targetDocId(projectId: string, key: string): string {
  return `${projectId}__${key}`.replace(/[^a-zA-Z0-9_:\-.@]/g, "-").slice(0, 300);
}

/** คีย์จาก body: ต้องอยู่ในรายชื่อของงานนี้เท่านั้น */
export function findTarget(targets: WorkTarget[] | undefined, key: unknown): WorkTarget | null {
  if (typeof key !== "string" || !key) return null;
  return (targets || []).find((t) => t.key === key) || null;
}

export function isTargetStatus(v: unknown): v is TargetStatus {
  return typeof v === "string" && (TARGET_STATUSES as string[]).includes(v);
}

/** สถานะที่ใช้จริง: มีรูปแล้ว = ได้รูป เสมอ (กันลืมเปลี่ยนสถานะตอนแนบรูป) */
export function effectiveStatus(record: Pick<TargetRecord, "status" | "images"> | undefined): TargetStatus {
  if (!record) return "todo";
  if (record.images.length > 0) return "got";
  return record.status === "got" ? "contacted" : record.status;
}

export function summarizeTargets(targets: WorkTarget[], records: Record<string, TargetRecord | undefined>) {
  const counts: Record<TargetStatus, number> = { todo: 0, contacted: 0, got: 0, declined: 0 };
  for (const t of targets) counts[effectiveStatus(records[t.key])] += 1;
  return { total: targets.length, counts, reached: targets.length - counts.todo };
}

export function matchesQuery(target: WorkTarget, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [target.label, target.sub, target.phone].some((v) => (v || "").toLowerCase().includes(q));
}
