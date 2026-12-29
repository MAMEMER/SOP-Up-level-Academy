import Link from "next/link";
import { TEACH_PART_ENABLED } from "../lib/kpi-v2-person-numbers.ts";
import { Fragment, Suspense } from "react";
import { fetchAttempts, fetchPassRules, fetchSets } from "../lib/exam-run-store.ts";
import { ATTEMPT_STATE_LABEL } from "../lib/exam-run.ts";
import { listPlanAnswersFor } from "../lib/plan-exam-store.ts";
import { fetchSkillSessions } from "../lib/skill-session-store.ts";
import { fetchStaffEvals } from "../lib/staff-eval-store.ts";
import { evalPositionFor, itemsFor, monthlyGrade, skillById, skillResult, systemItems } from "../lib/staff-eval-criteria.ts";
import { fetchMistakes, fetchPeerReviews } from "../lib/kpi-v2-store.ts";
import { loadPersonNumbers, loadSalesOverview } from "../lib/kpi-v2-person-server.ts";
import { personSales, shiftRoster } from "../lib/sales-breakdown.ts";
import { listStaff } from "../lib/staff-store.ts";
import { SalesMethod, SalesPersonBlock } from "./SalesBreakdown.tsx";
import { calculateKpiV2, groupLabels, missingLabels, positionLabels } from "../lib/kpi-v2-score.ts";
import { storeKpiNumbers } from "../lib/kpi-v2-data.ts";
import { KpiScoreBar, KpiScoreBarHelp } from "./KpiScoreBar.tsx";
import { fetchAllWorkProjects } from "../lib/work-projects-server-store.ts";
import { OUTCOME_LABEL } from "../lib/project-review.ts";
import { loadAutoSystem } from "../lib/staff-eval-auto-server.ts";
import { examHistoryRows, examSummary, mistakeRows, recentPeriods, taskReviewRows } from "../lib/staff-record.ts";
import type { MistakeRecord } from "../lib/mistake-log.ts";


import { MIN_RATERS_TO_SHOW, scorePeerReviews } from "../lib/peer-review.ts";

// ผลงานรายคน — ทุกคะแนนของพนักงาน 1 คน พร้อมที่มา. ใช้ 2 ที่: เจ้าของดูได้ทุกคน (/admin/staff-record)
// และพนักงานดูของตัวเอง (/my-record). mode "self" ซ่อนลิงก์หน้าแอดมิน หมายเหตุของผู้คุมสอบ และผล 360 ที่คนประเมินยังไม่ถึงเกณฑ์.

export type RecordMode = "owner" | "self";
export type RecordPerson = { code: string; name: string; branch: string; position?: "temporary" | "regular" | "branch_manager"; fullTime: boolean };
type Person = RecordPerson;


const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์" };
const dayFmt = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" });
const monthFmt = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" });

function day(value: string | null | undefined) {
  if (!value) return "";
  const d = new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value);
  return Number.isNaN(d.getTime()) ? value : dayFmt.format(d);
}
const monthLabel = (period: string) => monthFmt.format(new Date(`${period}-01T00:00:00+07:00`));
const examGroupShort: Record<string, string> = { sell: "ขาย", game: "เกม", event: "อีเวนต์", grade: "ตั้งราคา", art: "Art", plan: "วางแผน" };
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));

function Unavailable() {
  return <p className="sr-empty">โหลดข้อมูลส่วนนี้ไม่ได้ ลองเปิดใหม่อีกครั้ง</p>;
}

function Source({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href) return null;
  return <p className="sr-source">ที่มา <Link href={href}>{children}</Link></p>;
}

async function KpiSection({ person, period, mistakes, self }: { person: Person; period: string; mistakes: MistakeRecord[] | null; self: boolean }) {
  const [numbers, reviews, store] = await Promise.all([
    loadPersonNumbers(person.code, period, person.position).catch(() => undefined),
    fetchPeerReviews(period).catch(() => null),
    storeKpiNumbers(period)
  ]);
  if (!mistakes || !reviews) return <Unavailable />;
  const row = calculateKpiV2(period, [{ code: person.code, branch: person.branch, position: person.position, numbers }], mistakes, reviews, store)[0];
  const waiting = 100 - row.counted;
  const partsWithData = row.revenueParts.filter((part) => part.score !== null).length;
  return (
    <>
      <p className="sr-total">
        <b>{row.total === null ? "ยังไม่มีข้อมูล" : row.total.toFixed(1)}</b>
        <span>คะแนนรวม {monthLabel(period)} · {positionLabels[row.position]}{row.trial ? " · รอบทดลอง ยังไม่นับเตือน" : row.band ? ` · ${row.band}` : ""}</span>
      </p>
      <KpiScoreBar groups={row.groups} />
      <KpiScoreBarHelp />
      {row.earned !== null ? (
        <p className="sr-note">
          เก็บได้ {num(row.earned)} จาก {row.counted} คะแนน
          {waiting > 0 ? ` · อีก ${waiting} คะแนนยังไม่มีข้อมูล จึงยังไม่นำมาคิด คะแนนรวมด้านบนเทียบจาก ${row.counted} คะแนนที่มีข้อมูลแล้ว` : " · ข้อมูลครบทุกหมวด"}
        </p>
      ) : null}
      <ul className="sr-rows">
        {row.groups.filter((g) => g.weight > 0).map((g) => (
          <Fragment key={g.group}>
            <li>
              <div>
                <strong>{groupLabels[g.group]}</strong>
                <small>สัดส่วน {g.weight} คะแนน{g.score === null ? "" : ` · คะแนนหมวด ${num(g.score)} จาก 100`}{g.group === "advanced" ? " · สอบปฏิบัติ + งานที่มอบหมาย" : ""}{g.group === "revenue" && partsWithData ? ` · เฉลี่ยจาก ${partsWithData} ใน 4 ส่วนด้านล่าง` : ""}</small>
              </div>
              <span className="sr-score">{g.points === null ? <em>ยังไม่มีข้อมูล</em> : `${num(g.points)} จาก ${g.weight}`}</span>
            </li>
            {g.group === "advanced" && numbers?.exam ? (
              <li className="is-sub">
                <div>
                  <strong>สอบปฏิบัติ (สกิลติดตัว)</strong>
                  <small>เฉลี่ยจาก {numbers.exam.groups.length} ใน {numbers.exam.of} สกิลที่สอบแล้ว · {numbers.exam.groups.map((x) => `${examGroupShort[x.group]} ${num(x.score)}`).join(" · ")}</small>
                </div>
                <span className="sr-score">{num(numbers.exam.score)} จาก 100</span>
              </li>
            ) : null}
            {g.group === "advanced" && numbers?.teach ? (
              <li className="is-sub">
                <div>
                  <strong>สอนเกมลูกค้า</strong>
                  <small>{numbers.teach.senafestShifts === undefined ? `เป้า ${numbers.teach.base} ครั้ง` : numbers.teach.target === 0 ? `เดือนนี้เข้าเสนาเฟสท์ ${numbers.teach.senafestShifts} จาก ${numbers.teach.totalShifts} กะ ไม่นับส่วนนี้` : `เข้าเสนาเฟสท์ ${numbers.teach.senafestShifts} จาก ${numbers.teach.totalShifts} กะ · เป้าเต็ม ${numbers.teach.base} ครั้ง ปรับตามกะเหลือ ${numbers.teach.target}`}</small>
                </div>
                <span className="sr-score">{numbers.teach.target === 0 ? <em>ไม่นับ</em> : <>{numbers.teach.count} จาก {numbers.teach.target} ครั้ง{TEACH_PART_ENABLED ? null : <i>ยังไม่นับคะแนน</i>}</>}</span>
              </li>
            ) : null}
            {g.group === "advanced" && numbers?.skill ? (
              <li className="is-sub"><div><strong>สกิลถึงระดับตามตำแหน่ง</strong></div><span className="sr-score">{numbers.skill.met} จาก {numbers.skill.required}</span></li>
            ) : null}
            {g.group === "revenue" ? row.revenueParts.map((part) => (
              <li key={part.key} className="is-sub">
                <div><strong>{missingLabels[part.key]}</strong></div>
                <span className="sr-score">{part.score === null ? <em>ยังไม่มีข้อมูล</em> : `${num(part.score)} จาก 100`}</span>
              </li>
            )) : null}
          </Fragment>
        ))}
      </ul>
      {row.capped ? <p className="sr-note">ติดเพดาน 89.9 เพราะร้านยังไม่ถึง 90% ของเป้า</p> : null}
      {!row.incentiveEligible && row.groups[0].score !== null ? <p className="sr-note">งานพื้นฐานต่ำกว่า 90 จึงไม่มีสิทธิ์ incentive</p> : null}
      {row.missing.length ? <p className="sr-note">หมวดที่ยังไม่มีข้อมูล (ไม่นำมาคิด): {row.missing.map((part) => missingLabels[part]).join(" · ")}</p> : null}
      <Source href={self ? `/my-kpi?period=${period}` : `/admin/kpi-v2?period=${period}`}>{self ? "คะแนน KPI ของฉัน" : "คะแนน KPI รายเดือน"}</Source>
    </>
  );
}

async function SalesSection({ person, period, self, today, canEdit }: { person: Person; period: string; self: boolean; today: string; canEdit: boolean }) {
  const [overview, staff] = await Promise.all([loadSalesOverview(period).catch(() => null), listStaff().catch(() => [])]);
  if (!overview) return <Unavailable />;
  return (
    <>
      <SalesPersonBlock
        data={personSales({ code: person.code, period, today, shifts: overview.shifts, rows: overview.rows, buckets: overview.buckets, store: overview.store })}
        split={{ period, viewer: person.code, editor: canEdit ? (self ? person.code : "*") : null, names: Object.fromEntries(staff.filter((p) => p.code).map((p) => [p.code, p.displayName || p.name || p.code])), onShift: shiftRoster(overview.shifts, period) }}
      />
      <SalesMethod growthPct={overview.growthPct} store={overview.store} />
      <Source href={self ? "/sales-progress" : `/admin/sales-breakdown?period=${period}`}>{self ? "ความคืบหน้ายอดขาย" : "ยอดขายรายคน ทุกคน"}</Source>
    </>
  );
}

async function AutoSection({ person, period, self }: { person: Person; period: string; self: boolean }) {
  const auto = await loadAutoSystem(person.code, period);
  if (!auto) return <Unavailable />;
  const items = itemsFor(systemItems, evalPositionFor(person.position, person.fullTime ? "full_time" : "part_time"));
  return (
    <>
      <ul className="sr-rows">
        {items.map((item) => {
          const a = auto[item.id];
          const value = a?.value;
          return (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <small>{a?.value == null && self ? "ข้อนี้ผู้ประเมินเป็นคนลงคะแนน" : a?.detail}{self ? null : <> · <Link href={a?.href || "/admin"}>ดูที่มา</Link></>}</small>
                {a?.lines.length ? <small className="sr-lines">{a.lines.slice(0, 5).join(" · ")}</small> : null}
              </div>
              <span className="sr-score is-inline">{value == null ? <em>{self ? "รอผู้ประเมิน" : "ต้องกดเอง"}</em> : value === "na" ? <em>ไม่มีงานนี้</em> : <>{4 - value}<i> / 4</i></>}</span>
            </li>
          );
        })}
      </ul>
      <Source href={self ? null : `/admin/staff-eval?staff=${encodeURIComponent(person.code)}`}>แบบประเมินพนักงาน (ส่วน ก ผลงานจากระบบ)</Source>
    </>
  );
}

export async function StaffRecordView({ person, period, today, mode, canEdit = false }: { person: Person; period: string; today: string; mode: RecordMode; canEdit?: boolean }) {
  const self = mode === "self";
  const code = person.code;
  const now = Date.now();
  const periods = recentPeriods(today.slice(0, 7), 3);
  const [sets, attempts, rules, plans, sessions, evals, mistakes, projects, peerMonths] = await Promise.all([
    fetchSets().catch(() => null),
    fetchAttempts({ staffCode: code }).catch(() => null),
    fetchPassRules(),
    listPlanAnswersFor(code).catch(() => null),
    fetchSkillSessions(code).catch(() => null),
    fetchStaffEvals(code).catch(() => null),
    fetchMistakes(code).catch(() => null),
    fetchAllWorkProjects().catch(() => null),
    Promise.all(periods.map((p) => fetchPeerReviews(p).then((rows) => ({ period: p, score: scorePeerReviews(rows.filter((r) => r.period === p), code) })).catch(() => null)))
  ]);

  const exams = sets && attempts ? examHistoryRows(sets, attempts, rules, code, now) : null;
  const examSum = exams ? examSummary(exams) : null;
  const wrongs = mistakes ? mistakeRows(mistakes, code) : null;
  const liveWrongs = wrongs?.filter((w) => w.status !== "voided") || [];
  const reviews = projects ? taskReviewRows(projects, code) : null;
  const reviewPoints = reviews?.reduce((sum, r) => sum + r.points, 0) ?? 0;
  const skillRows = sessions ? [...sessions].sort((a, b) => b.at.localeCompare(a.at)) : null;
  const evalRows = evals ? [...evals].sort((a, b) => b.round.localeCompare(a.round)) : null;

  const stats: { href: string; label: string; value: string; sub: string }[] = [
    { href: "#exam", label: "ข้อสอบออนไลน์", value: examSum?.latest == null ? "–" : `${num(examSum.latest)}%`, sub: examSum ? `ล่าสุด · สอบ ${examSum.taken} ครั้ง ผ่าน ${examSum.passed}` : "โหลดไม่ได้" },
    { href: "#skill", label: "สอบสกิล", value: skillRows ? String(skillRows.length) : "–", sub: "ครั้งที่บันทึกไว้" },
    { href: "#eval", label: "แบบประเมินรายเดือน", value: evalRows?.[0]?.monthlyTotal == null ? "–" : String(evalRows[0].monthlyTotal), sub: evalRows?.[0] ? `รอบ ${monthLabel(evalRows[0].round)} · เต็ม 100` : "ยังไม่มีใบที่บันทึก" },
    { href: "#mistake", label: "ความผิด SOP", value: wrongs ? String(liveWrongs.length) : "–", sub: "รายการที่ยังมีผล" },
    { href: "#task", label: "งานที่มอบหมาย", value: reviews ? signed(reviewPoints) : "–", sub: reviews ? `คะแนนรวมจาก ${reviews.length} ผลตรวจ` : "โหลดไม่ได้" }
  ];

  return (
    <>
      <nav className="sr-stats" aria-label="สรุปคะแนน">
        {stats.map((s) => (
          <a key={s.href} href={s.href}><span>{s.label}</span><b>{s.value}</b><small>{s.sub}</small></a>
        ))}
      </nav>

      <section className="sr-sec" id="exam">
        <p className="eyebrow">สอบข้อเขียน</p>
        <h3>ข้อสอบออนไลน์ ทุกครั้งที่สอบ</h3>
        {examSum && examSum.graded > 0 ? <p className="sr-lead">ตรวจครบแล้ว {examSum.graded} ครั้ง · เฉลี่ย {num(examSum.average!)}% · สูงสุด {num(examSum.best!)}% · ผ่าน {examSum.passed} ครั้ง</p> : null}
        {!exams ? <Unavailable /> : exams.length === 0 ? <p className="sr-empty">ยังไม่เคยสอบข้อสอบออนไลน์</p> : (
          <ul className="sr-rows">
            {exams.map((row) => {
              const r = row.result;
              const o = r?.overall;
              const tone = !r || r.passed === null ? "wait" : r.passed ? "ok" : "bad";
              return (
                <li key={row.attemptId}>
                  <div>
                    <strong>{row.title}</strong>
                    <small>{day(row.date)}{row.rounds > 1 ? ` · รอบที่ ${row.round} จาก ${row.rounds}` : ""} · <Link href={self ? `/exam?set=${encodeURIComponent(row.setId)}&round=${encodeURIComponent(row.attemptId)}` : row.href}>{self ? "ดูผลรายข้อ" : "เปิดใบคำตอบ"}</Link></small>
                    {o ? <small>ปรนัย {o.mcCorrect}/{o.mcTotal}{o.essayCount ? ` · ข้ออธิบาย ${num(o.essayPoints)}/${o.essayMax}${o.essayGraded < o.essayCount ? ` (ตรวจแล้ว ${o.essayGraded} จาก ${o.essayCount} ข้อ)` : ""}` : ""} · รวม {num(o.raw)}/{o.max} · เกณฑ์ผ่าน {r!.minPercent}%</small> : null}
                    {r && r.categories.length > 1 ? (
                      <details>
                        <summary>คะแนนแยกหมวด</summary>
                        <ul className="sr-cats">
                          {r.categories.map((c) => (
                            <li key={c.cat}><span>{c.cat}{c.critical ? " (หมวดบังคับผ่าน)" : ""}</span><b className={c.passed === false ? "is-bad" : undefined}>{num(c.percent)}%</b></li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                  <span className={`sr-score is-${tone}`}>
                    {o ? `${num(o.percent)}%` : <em>{ATTEMPT_STATE_LABEL[row.state]}</em>}
                    {r ? <i>{r.passed === null ? "รอตรวจข้ออธิบาย" : r.passed ? "ผ่าน" : "ไม่ผ่าน"}</i> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Source href={self ? "/exam" : "/admin/exam-sets"}>{self ? "ข้อสอบออนไลน์" : "ชุดข้อสอบออนไลน์ + ตรวจ"}</Source>
      </section>

      <section className="sr-sec" id="plan">
        <p className="eyebrow">สอบปฏิบัติ</p>
        <h3>โจทย์วางแผนสินค้า</h3>
        {!plans ? <Unavailable /> : plans.length === 0 ? <p className="sr-empty">ยังไม่เคยทำโจทย์วางแผนสินค้า</p> : (
          <ul className="sr-rows">
            {plans.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{BRANCH_LABEL[p.branch] || p.branch || "ยังไม่เลือกสาขา"} · สั่งของ {p.exam.order.length} รายการ นับของ {p.exam.count.length} รายการ</strong>
                  <small>{day(p.submittedAt || p.savedAt || p.createdAt)} · ตอบแล้ว {Object.values(p.answers || {}).filter((v) => String(v).trim()).length} ช่อง · โจทย์นี้ไม่มีคะแนนเป็นตัวเลข ต้องเปิดเทียบเฉลย</small>
                </div>
                <span className="sr-score"><em>{p.status === "assigned" ? "ยังไม่ส่ง" : p.status === "submitted" ? "ส่งแล้ว" : "คนคุมสอบกรอก"}</em></span>
              </li>
            ))}
          </ul>
        )}
        <Source href={self ? "/my-plan-exam" : "/admin/plan-exam"}>โจทย์สอบวางแผนสินค้า</Source>
      </section>

      <section className="sr-sec" id="skill">
        <p className="eyebrow">สกิลติดตัว</p>
        <h3>สอบสกิล ทุกครั้งที่บันทึก</h3>
        {!skillRows ? <Unavailable /> : skillRows.length === 0 ? <p className="sr-empty">ยังไม่มีรายการสอบสกิล</p> : (
          <ul className="sr-rows">
            {skillRows.map((s) => {
              const skill = skillById(s.skillId);
              const res = skill ? skillResult(skill, s.scores) : { state: "none" as const };
              return (
                <li key={s.id}>
                  <div>
                    <strong>{skill?.name || s.skillId}</strong>
                    <small>{day(s.at)} · คุมสอบโดย {s.by}</small>
                    {skill ? <small className="sr-lines">{skill.criteria.map((c, i) => `${c.name} ${s.scores[i] == null ? "ไม่ได้สอบ" : s.scores[i]}`).join(" · ")}</small> : null}
                    {s.note && !self ? <small>หมายเหตุ: {s.note}</small> : null}
                  </div>
                  <span className="sr-score">
                    {res.state === "done" ? <>ระดับ {res.level}<i>เฉลี่ย {res.avg.toFixed(1)} / 4</i></> : res.state === "partial" ? <>{res.avg.toFixed(1)}<i>สอบ {res.rated} จาก {res.of} ข้อ</i></> : <em>ไม่มีคะแนน</em>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Source href={self ? "/work-guide" : `/admin/staff-eval?staff=${encodeURIComponent(code)}#skills`}>{self ? "คู่มืองานของฉัน (เกณฑ์สกิลแต่ละระดับ)" : "แบบประเมินพนักงาน (สกิลติดตัว)"}</Source>
      </section>

      <section className="sr-sec" id="eval">
        <p className="eyebrow">ประเมินรายเดือน</p>
        <h3>แบบประเมินที่บันทึกไว้</h3>
        {!evalRows ? <Unavailable /> : evalRows.length === 0 ? <p className="sr-empty">ยังไม่มีใบประเมินที่บันทึก</p> : (
          <ul className="sr-rows">
            {evalRows.map((e) => (
              <li key={e.id}>
                <div>
                  <strong>รอบ {monthLabel(e.round)}</strong>
                  <small>{e.position === "ft" ? "ใบประจำ" : "ใบชั่วคราว"} · บันทึกโดย {e.by} · {day(e.updatedAt)}</small>
                </div>
                <span className="sr-score">{e.monthlyTotal == null ? <em>ยังประเมินไม่ครบ</em> : <>{e.monthlyTotal}<i>{monthlyGrade(e.monthlyTotal, Boolean(e.answers?.gate)).label}</i></>}</span>
              </li>
            ))}
          </ul>
        )}
        <Source href={self ? null : `/admin/staff-eval?staff=${encodeURIComponent(code)}`}>แบบประเมินพนักงาน</Source>
      </section>

      <section className="sr-sec" id="system">
        <p className="eyebrow">ระบบนับให้เอง</p>
        <h3>ผลงานจากระบบ {monthLabel(period)}</h3>
        <form className="sr-month">
          {self ? null : <input type="hidden" name="staff" value={code} />}
          <label>เดือน<input type="month" name="period" defaultValue={period} max={today.slice(0, 7)} /></label>
          <button type="submit">ดู</button>
        </form>
        <Suspense key={`a-${code}-${period}`} fallback={<p className="sr-empty">กำลังนับตัวเลขจากระบบ</p>}>
          <AutoSection person={person} period={period} self={self} />
        </Suspense>
      </section>

      <section className="sr-sec" id="kpi">
        <p className="eyebrow">KPI รายเดือน</p>
        <h3>คะแนน KPI {monthLabel(period)}</h3>
        <Suspense key={`k-${code}-${period}`} fallback={<p className="sr-empty">กำลังคิดคะแนน ส่วนนี้ดึงยอดขายจาก StoreHub ใช้เวลาสักครู่</p>}>
          <KpiSection person={person} period={period} mistakes={mistakes} self={self} />
        </Suspense>
      </section>

      <section className="sr-sec" id="sales">
        <p className="eyebrow">สร้างรายได้</p>
        <h3>ยอดขายสินค้า {monthLabel(period)}</h3>
        <Suspense key={`s-${code}-${period}`} fallback={<p className="sr-empty">กำลังดึงยอดขายจาก StoreHub ใช้เวลาสักครู่</p>}>
          <SalesSection person={person} period={period} self={self} today={today} canEdit={canEdit} />
        </Suspense>
      </section>

      <section className="sr-sec" id="peer">
        <p className="eyebrow">ทีมและการสื่อสาร</p>
        <h3>ผลประเมิน 360 จากเพื่อนร่วมกะ</h3>
        <ul className="sr-rows">
          {peerMonths.map((m, i) => (
            <li key={periods[i]}>
              <div>
                <strong>{monthLabel(periods[i])}</strong>
                <small>{m ? `${m.score.raters} คนประเมิน` : "โหลดไม่ได้"}{self ? (m && m.score.raters > 0 && m.score.raters < MIN_RATERS_TO_SHOW ? ` · จะเห็นคะแนนเมื่อมีคนประเมินครบ ${MIN_RATERS_TO_SHOW} คน` : "") : <> · <Link href={`/admin/peer-review?period=${periods[i]}`}>ดูรายข้อ</Link></>}</small>
              </div>
              <span className="sr-score is-inline">{m?.score.score == null ? <em>ยังไม่มีคนประเมิน</em> : self && m.score.raters < MIN_RATERS_TO_SHOW ? <em>รอคนประเมินเพิ่ม</em> : <>{num(m.score.score)}<i> / 100</i></>}</span>
            </li>
          ))}
        </ul>
        <Source href={self ? "/peer-review" : "/admin/peer-review"}>{self ? "ประเมินเพื่อนร่วมกะ (360)" : "ผลประเมิน 360"}</Source>
      </section>

      <section className="sr-sec" id="mistake">
        <p className="eyebrow">งานพื้นฐาน</p>
        <h3>บันทึกความผิด SOP</h3>
        {!wrongs ? <Unavailable /> : wrongs.length === 0 ? <p className="sr-empty">ไม่มีบันทึกความผิด</p> : (
          <ul className="sr-rows">
            {wrongs.map((w) => (
              <li key={w.id} className={w.status === "voided" ? "is-void" : undefined}>
                <div>
                  <strong>{w.taskCode} {w.taskName}</strong>
                  <small>{day(w.date)} · {w.level} · {w.status === "voided" ? "ยกเลิกแล้ว" : w.status === "appealed" ? "กำลังโต้แย้ง" : w.status === "decided" ? "ตัดสินแล้ว ยืนตามเดิม" : "บันทึกแล้ว"}</small>
                  {w.note ? <small>{w.note}</small> : null}
                </div>
                <span className={`sr-score${w.points ? " is-bad" : ""}`}>{w.points === null ? <em>กลุ่มนี้เหลือ 0</em> : w.points === 0 ? <em>ไม่หัก</em> : `−${w.points}`}</span>
              </li>
            ))}
          </ul>
        )}
        <Source href={self ? "/mistakes" : "/admin/mistakes"}>{self ? "บันทึกความผิดของฉัน (โต้แย้งได้ใน 3 วัน)" : "บันทึกความผิด SOP"}</Source>
      </section>

      <section className="sr-sec" id="task">
        <p className="eyebrow">งานขั้นสูง</p>
        <h3>ผลตรวจงานที่มอบหมาย</h3>
        {!reviews ? <Unavailable /> : reviews.length === 0 ? <p className="sr-empty">ยังไม่มีงานที่ตรวจแล้ว</p> : (
          <ul className="sr-rows">
            {reviews.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.title}</strong>
                  <small>{day(r.date)} · {OUTCOME_LABEL[r.outcome]}{r.daysLate ? ` · ช้า ${r.daysLate} วัน` : ""}{r.manual ? " · เจ้าของปรับคะแนนเอง" : ""} · ตรวจโดย {r.by}</small>
                  {r.note ? <small>{r.note}</small> : null}
                </div>
                <span className={`sr-score${r.points < 0 ? " is-bad" : r.points > 0 ? " is-ok" : ""}`}>{signed(r.points)}</span>
              </li>
            ))}
          </ul>
        )}
        <Source href={self ? "/my-tasks/file" : `/admin/task-review/${encodeURIComponent(code)}`}>{self ? "แฟ้มงานของฉัน" : "ตรวจงานที่มอบหมาย"}</Source>
      </section>

      {self ? null : (
        <section className="sr-sec">
          <p className="eyebrow">หน้าอื่นของคนนี้</p>
          <h3>ดูต่อ</h3>
          <p className="sr-links">
            <Link href="/admin/performance-score">คะแนนพนักงานแบบเดิม (เข้างาน เช็คลิสต์ สต็อก)</Link>
            <Link href="/admin/flower-target">ดอกไม้เดือนนี้</Link>
            <Link href="/admin/payroll">เงินเดือน</Link>
          </p>
        </section>
      )}
    </>
  );
}
