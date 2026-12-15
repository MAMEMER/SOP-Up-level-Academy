import {
  deductionFor,
  isVoided,
  levelLabel,
  monthlyGroupScores,
  taskByCode,
  type MistakeRecord,
  type MistakeGroup
} from "./mistake-log.ts";

export type StaffBaseScoreLine = {
  id: string;
  date: string;
  taskCode: string;
  taskName: string;
  group: MistakeGroup;
  level: string;
  points: number | null;
  firstUnintentional: boolean;
  status: "voided" | "appealed" | "decided" | "recorded";
};

export function staffBaseScoreBreakdown(records: MistakeRecord[], staffCode: string, period: string) {
  // Scope before calculating or returning anything so a caller can never expose
  // another employee's record, even if its data source returns too much.
  const ownRecords = records.filter((record) => record.staffCode === staffCode);
  const groups = monthlyGroupScores(ownRecords, staffCode, period);
  const history: StaffBaseScoreLine[] = ownRecords
    .filter((record) => {
      const group = taskByCode(record.taskCode)?.group;
      return record.date.startsWith(period) && (group === "1.1" || group === "2.1");
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .map((record) => {
      const task = taskByCode(record.taskCode);
      const points = deductionFor(record, ownRecords);
      return {
        id: record.id,
        date: record.date,
        taskCode: record.taskCode,
        taskName: task?.name || "งานที่ระบุในบันทึก",
        group: task?.group === "2.1" ? "2.1" as const : "1.1" as const,
        level: levelLabel(record.level),
        points,
        firstUnintentional: record.level === "unintentional" && points === 0 && !isVoided(record),
        status: isVoided(record) ? "voided" as const : record.decision ? "decided" as const : record.appeal ? "appealed" as const : "recorded" as const
      };
    });

  return { groups, history };
}
