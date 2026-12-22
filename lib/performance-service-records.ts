import { assignedWorkScoringStatus, normalizeAssignedWorkStatus } from "./assigned-work-status.ts";
import type { AssignedWorkStatus } from "./assigned-work-status-labels.ts";
import type { ServiceEvent } from "./performance-score.ts";
import { restListCollection, restUpsertDoc } from "./firestore-rest.ts";
import type { StockCheckRecord } from "./stock-check-records.ts";
import type { ChecklistAuditRecord } from "./checklist-audit-records.ts";
import type { ScoreAdjustment } from "./score-adjustments.ts";
import type { KpiRules } from "./kpi-rules.ts";

const SERVICE_COLLECTION = "sop_service_records";
const ASSIGNED_COLLECTION = "sop_assigned_records";
const STANDARDS_COLLECTION = "sop_store_standards_records";

export type CustomerServiceRecord = {
  id: string;
  workDate: string;
  employeeName: string;
  bucket: ServiceEvent["bucket"];
  severity: ServiceEvent["severity"];
  count: number;
  note: string;
  /** URL or note pointing to proof (screenshot / chat link) */
  evidence?: string;
  recordedAt: string;
};

export type CustomerServiceRecordInput = Omit<CustomerServiceRecord, "id" | "recordedAt">;

export type AssignedWorkRecord = {
  id: string;
  workDate: string;
  employeeName: string;
  title: string;
  status: AssignedWorkStatus;
  note: string;
  /** URL or note pointing to proof (screenshot / chat link) */
  evidence?: string;
  trackingNumber?: string;
  imageEvidence?: string[];
  recordedAt: string;
  submittedAt?: string;
  updatedAt?: string;
  // Multi-assign grouping (ticket S3JjyiwLxyHLpPn6uOyX): when the same task is handed to
  // several named staff at once, each person still gets their OWN record (so each is scored
  // independently on how THEY did it) but they share a groupId so the UI can show them as one
  // task and the owner can tell "งานเดียวกันมอบหลายคน" apart from unrelated same-title records.
  // Absent on single-assignee records and on legacy "ทีม บางแค" team records.
  groupId?: string;
  /** how many staff the shared task was handed to (only set on grouped records) */
  assigneeCount?: number;
};

export type AssignedWorkRecordInput = Omit<AssignedWorkRecord, "id" | "recordedAt">;

/**
 * "มาตรฐานร้าน" — a manual quality score an admin keys in by hand (0-100), kept
 * deliberately OUT of EmployeePerformanceScore.categories / totalScore so it never touches
 * incentive % or salary deductions (ticket: หัวข้อ "มาตรฐานร้าน" เฉพาะหน้า
 * /admin/performance-score — เนมเลือกให้แสดงแยกต่างหาก ไม่ผูกกับคะแนน 100 ที่ใช้คิดเงินเดือน).
 */
export type StoreStandardsRecord = {
  id: string;
  workDate: string;
  employeeName: string;
  score: number;
  note: string;
  /** URL or note pointing to proof (screenshot / chat link) */
  evidence?: string;
  recordedAt: string;
};

export type StoreStandardsRecordInput = Omit<StoreStandardsRecord, "id" | "recordedAt">;

export type PerformanceDailyStore = {
  serviceRecords: CustomerServiceRecord[];
  assignedWorkRecords: AssignedWorkRecord[];
  /** manual "มาตรฐานร้าน" score records — see StoreStandardsRecord above */
  storeStandardsRecords?: StoreStandardsRecord[];
  /** owner-entered stock checks — the input for the Stock KPI category */
  stockCheckRecords: StockCheckRecord[];
  /** admin-entered checklist audits (สุ่มตรวจ) — the manual half of the Checklist category */
  checklistAuditRecords?: ChecklistAuditRecord[];
  /** owner corrections in points, with a reason each */
  scoreAdjustments?: ScoreAdjustment[];
  /** the scoring rulebook in force — owner-tuned at /admin/kpi-rules */
  kpiRules?: KpiRules;
};

function recordId(prefix: string, input: { workDate: string; employeeName: string }, recordedAt: string) {
  return `${prefix}-${input.workDate}-${input.employeeName}-${recordedAt}`.replace(/[^a-zA-Z0-9-]/g, "-");
}

export function addCustomerServiceRecord(records: CustomerServiceRecord[], input: CustomerServiceRecordInput, recordedAt = new Date().toISOString()) {
  return [
    ...records,
    {
      ...input,
      count: Math.max(1, Math.round(input.count || 1)),
      note: input.note.trim(),
      evidence: (input.evidence || "").trim() || undefined,
      recordedAt,
      id: recordId("service", input, recordedAt)
    }
  ];
}

export function addAssignedWorkRecord(records: AssignedWorkRecord[], input: AssignedWorkRecordInput, recordedAt = new Date().toISOString()) {
  return [
    ...records,
    {
      ...input,
      title: input.title.trim(),
      // New assignment, nothing submitted yet -> normalize to the neutral status. The UI
      // shows "ยังไม่ส่งงาน" regardless of this value until submittedAt is set.
      status: normalizeAssignedWorkStatus(input.status),
      note: input.note.trim(),
      evidence: (input.evidence || "").trim() || undefined,
      trackingNumber: (input.trackingNumber || "").trim() || undefined,
      imageEvidence: input.imageEvidence?.filter(Boolean),
      recordedAt,
      id: recordId("assigned", input, recordedAt)
    }
  ];
}

export function addStoreStandardsRecord(records: StoreStandardsRecord[], input: StoreStandardsRecordInput, recordedAt = new Date().toISOString()) {
  return [
    ...records,
    {
      ...input,
      score: Math.min(100, Math.max(0, Math.round(input.score))),
      note: input.note.trim(),
      evidence: (input.evidence || "").trim() || undefined,
      recordedAt,
      id: recordId("standards", input, recordedAt)
    }
  ];
}

/**
 * Assign one shared task to several named staff at once (ticket S3JjyiwLxyHLpPn6uOyX).
 *
 * Old behaviour forced a choice with no middle ground: either the "ทีม บางแค" sentinel
 * (which fans out to EVERY Bangkae member and gives them all one identical status) or
 * re-submitting the form per person (which produced disconnected records the system could
 * not tell were the same task). This writes one record PER selected person — so each is
 * scored independently on their own completion — while stamping a shared groupId so the batch
 * stays recognisable as a single task. A single-name call behaves exactly like the old
 * addAssignedWorkRecord (no groupId).
 */
export function addAssignedWorkRecords(
  records: AssignedWorkRecord[],
  input: Omit<AssignedWorkRecordInput, "employeeName" | "groupId" | "assigneeCount"> & { employeeNames: string[] },
  recordedAt = new Date().toISOString()
): AssignedWorkRecord[] {
  const { employeeNames, ...rest } = input;
  const uniqueNames = [...new Set(employeeNames.map((name) => name.trim()).filter(Boolean))];
  if (uniqueNames.length === 0) return records;
  const shared =
    uniqueNames.length > 1
      ? {
          groupId: `agrp-${rest.workDate}-${rest.title}-${recordedAt}`.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 140),
          assigneeCount: uniqueNames.length
        }
      : {};
  return uniqueNames.reduce(
    (acc, employeeName) => addAssignedWorkRecord(acc, { ...rest, employeeName, ...shared }, recordedAt),
    records
  );
}

export function customerServiceRecordsForDate(records: CustomerServiceRecord[], workDate: string) {
  return records.filter((record) => record.workDate === workDate);
}

export function assignedWorkRecordsForDate(records: AssignedWorkRecord[], workDate: string) {
  return records.filter((record) => record.workDate === workDate);
}

export function assignedWorkRecordById(records: AssignedWorkRecord[], id: string) {
  return records.find((record) => record.id === id) || null;
}

export function storeStandardsRecordsForDate(records: StoreStandardsRecord[], workDate: string) {
  return records.filter((record) => record.workDate === workDate);
}

export function storeStandardsAveragesByEmployee(records: StoreStandardsRecord[]) {
  const totals = new Map<string, { sum: number; count: number }>();
  records.forEach((record) => {
    const existing = totals.get(record.employeeName) || { sum: 0, count: 0 };
    totals.set(record.employeeName, { sum: existing.sum + record.score, count: existing.count + 1 });
  });
  return new Map([...totals.entries()].map(([employeeName, { sum, count }]) => [employeeName, { average: Math.round(sum / count), count }]));
}

export function customerServiceRecordsToEvents(records: CustomerServiceRecord[]) {
  const grouped = new Map<string, { employeeName: string; event: ServiceEvent }>();
  records.forEach((record) => {
    const key = `${record.employeeName}:${record.bucket}:${record.severity}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.event.count += record.count;
      return;
    }
    grouped.set(key, {
      employeeName: record.employeeName,
      event: { bucket: record.bucket, severity: record.severity, count: record.count, source: "manual" }
    });
  });
  return [...grouped.values()].sort((left, right) => `${left.employeeName}:${left.event.bucket}`.localeCompare(`${right.employeeName}:${right.event.bucket}`));
}

export function assignedWorkRecordsToWorks(
  records: AssignedWorkRecord[],
  teamAssignment?: { teamAssigneeName: string; teamMembers: string[] },
  now = new Date()
) {
  return records
    .filter((record) => record.title)
    .flatMap((record) => {
      const employeeNames = teamAssignment && record.employeeName === teamAssignment.teamAssigneeName
        ? teamAssignment.teamMembers
        : [record.employeeName];
      return employeeNames.map((employeeName) => ({
        employeeName,
        work: { title: record.title, status: assignedWorkScoringStatus(record, now), source: "manual" as const }
      }));
    })
    .sort((left, right) => `${left.employeeName}:${left.work.title}`.localeCompare(`${right.employeeName}:${right.work.title}`));
}

export function updateAssignedWorkRecords(
  records: AssignedWorkRecord[],
  id: string,
  input: { status?: AssignedWorkStatus; note: string; evidence?: string; trackingNumber?: string; imageEvidence?: string[] },
  recordedAt = new Date().toISOString()
): { records: AssignedWorkRecord[]; record: AssignedWorkRecord | null } {
  let updatedRecord: AssignedWorkRecord | null = null;
  const nextRecords = records.map((record) => {
    if (record.id !== id) return record;
    // ANY submission (employee or admin) resets the status to pending_review, unless the
    // admin explicitly chose a different status (needs_revision / completed) in this same
    // action — so a resubmission after "needs_revision" always flips back to pending_review.
    updatedRecord = {
      ...record,
      status: input.status || "pending_review",
      note: input.note.trim(),
      evidence: (input.evidence || "").trim() || undefined,
      trackingNumber: (input.trackingNumber || "").trim() || undefined,
      imageEvidence: input.imageEvidence?.filter(Boolean),
      submittedAt: recordedAt,
      updatedAt: recordedAt
    };
    return updatedRecord;
  });
  return { records: nextRecords, record: updatedRecord };
}

export async function fetchAssignedWorkRecords(workDate?: string) {
  const records = await restListCollection<AssignedWorkRecord>(ASSIGNED_COLLECTION, workDate ? { workDate } : {});
  // Normalize any legacy/old status value (pre-3-status refactor) on read so stored
  // records never break the new 3-value UI/scoring logic — see normalizeAssignedWorkStatus.
  return records.map((record) => ({
    ...record,
    status: normalizeAssignedWorkStatus(record.status)
  }));
}

// Records now persist in Firestore (sop_service_records / sop_assigned_records) so
// they survive Vercel cold starts — the old local-JSON store was ephemeral there.
export async function fetchPerformanceDailyStore(): Promise<PerformanceDailyStore> {
  // Stock checks are written with the service account, so they are fetched by the
  // server-only composer in lib/performance-daily-store.ts. Keeping that import out of
  // this module lets the record helpers here stay unit-testable.
  const [serviceRecords, assignedWorkRecords, storeStandardsRecords] = await Promise.all([
    restListCollection<CustomerServiceRecord>(SERVICE_COLLECTION),
    fetchAssignedWorkRecords(),
    restListCollection<StoreStandardsRecord>(STANDARDS_COLLECTION)
  ]);
  return { serviceRecords, assignedWorkRecords, storeStandardsRecords, stockCheckRecords: [], checklistAuditRecords: [], scoreAdjustments: [] };
}

export async function saveCustomerServiceRecord(input: CustomerServiceRecordInput) {
  const record = addCustomerServiceRecord([], input)[0];
  await restUpsertDoc(SERVICE_COLLECTION, record.id, {
    id: record.id,
    workDate: record.workDate,
    employeeName: record.employeeName,
    bucket: record.bucket,
    severity: record.severity,
    count: record.count,
    note: record.note,
    evidence: record.evidence,
    recordedAt: record.recordedAt
  });
  return record;
}

export async function saveAssignedWorkRecord(input: AssignedWorkRecordInput) {
  const record = addAssignedWorkRecord([], input)[0];
  await restUpsertDoc(ASSIGNED_COLLECTION, record.id, {
    id: record.id,
    workDate: record.workDate,
    employeeName: record.employeeName,
    title: record.title,
    status: record.status,
    note: record.note,
    evidence: record.evidence,
    recordedAt: record.recordedAt
  });
  return record;
}

export async function saveStoreStandardsRecord(input: StoreStandardsRecordInput) {
  const record = addStoreStandardsRecord([], input)[0];
  await restUpsertDoc(STANDARDS_COLLECTION, record.id, {
    id: record.id,
    workDate: record.workDate,
    employeeName: record.employeeName,
    score: record.score,
    note: record.note,
    evidence: record.evidence,
    recordedAt: record.recordedAt
  });
  return record;
}

/**
 * Persist a shared task assigned to one or more staff (ticket S3JjyiwLxyHLpPn6uOyX).
 * Writes one Firestore doc per selected person, linked by a shared groupId when >1.
 */
export async function saveAssignedWorkRecords(
  input: Omit<AssignedWorkRecordInput, "employeeName" | "groupId" | "assigneeCount"> & { employeeNames: string[] }
) {
  const created = addAssignedWorkRecords([], input);
  await Promise.all(
    created.map((record) =>
      restUpsertDoc(ASSIGNED_COLLECTION, record.id, {
        id: record.id,
        workDate: record.workDate,
        employeeName: record.employeeName,
        title: record.title,
        status: record.status,
        note: record.note,
        evidence: record.evidence,
        groupId: record.groupId,
        assigneeCount: record.assigneeCount,
        recordedAt: record.recordedAt
      })
    )
  );
  return created;
}

export async function updateAssignedWorkRecordSubmission(
  id: string,
  input: { status?: AssignedWorkStatus; note: string; evidence?: string; trackingNumber?: string; imageEvidence?: string[] },
  recordedAt = new Date().toISOString()
) {
  const store = await fetchPerformanceDailyStore();
  const updated = updateAssignedWorkRecords(store.assignedWorkRecords, id, input, recordedAt);
  if (!updated.record) return { store, record: null };

  await restUpsertDoc(ASSIGNED_COLLECTION, updated.record.id, {
    id: updated.record.id,
    workDate: updated.record.workDate,
    employeeName: updated.record.employeeName,
    title: updated.record.title,
    status: updated.record.status,
    note: updated.record.note,
    evidence: updated.record.evidence,
    trackingNumber: updated.record.trackingNumber,
    imageEvidence: updated.record.imageEvidence,
    submittedAt: updated.record.submittedAt,
    updatedAt: updated.record.updatedAt,
    recordedAt: updated.record.recordedAt
  });
  const next = { ...store, assignedWorkRecords: updated.records };
  return { store: next, record: updated.record };
}
