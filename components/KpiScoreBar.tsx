import Link from "next/link";
import { groupLabels, type Group } from "../lib/kpi-v2-score.ts";

type BarGroup = { group: Group; weight: number; score: number | null; points: number | null };
const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("th-TH", { maximumFractionDigits: 1 });

// One bar = 100 points. Each segment is as wide as its group's weight;
// the solid part is what was earned, the see-through part is what is left.
export function KpiScoreBar({ groups, hrefFor }: { groups: BarGroup[]; hrefFor?: (group: Group) => string }) {
  const shown = groups.filter((g) => g.weight > 0);
  const summary = shown.map((g) => `${groupLabels[g.group]} ${g.points === null ? "ยังไม่มีข้อมูล" : `${one(g.points)} จาก ${g.weight}`}`).join(", ");
  return (
    <div className="kpi-bar">
      <div className="kpi-bar__track" role="img" aria-label={`แท่งคะแนน: ${summary}`}>
        {shown.map((g) => (
          <span key={g.group} className={`kpi-bar__seg is-${g.group}${g.points === null ? " is-wait" : ""}`} style={{ flexGrow: g.weight }}>
            {g.points === null ? null : <i style={{ width: `${Math.max(0, Math.min(100, (g.points / g.weight) * 100))}%` }} />}
          </span>
        ))}
      </div>
      <ul className="kpi-bar__legend">
        {shown.map((g) => {
          const body = (
            <>
              <span className={`kpi-bar__key is-${g.group}${g.points === null ? " is-wait" : ""}`} aria-hidden="true" />
              <span className="kpi-bar__label">{groupLabels[g.group]}</span>
              <b>{g.points === null ? <em>ยังไม่มีข้อมูล</em> : <>{one(g.points)} <small>จาก {g.weight}</small></>}</b>
            </>
          );
          return <li key={g.group}>{hrefFor ? <Link href={hrefFor(g.group)}>{body}</Link> : <div>{body}</div>}</li>;
        })}
      </ul>
    </div>
  );
}

export function KpiScoreBarHelp() {
  return <p className="kpi-bar__help">แท่งเต็ม = 100 คะแนน แบ่งช่องตามสัดส่วนของตำแหน่ง · สีทึบคือคะแนนที่เก็บได้ · สีโปร่งคือคะแนนที่ยังไม่ได้ · ลายขีดคือหมวดที่ยังไม่มีข้อมูล</p>;
}
