import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { isPeriod, MIN_RATERS_TO_SHOW, scorePeerReviews } from "../../../../lib/peer-review.ts";
import { formatWorkDate } from "../../../../lib/workflow-records.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { monthlyKpiV2 } from "../../../../lib/kpi-v2-data.ts";
import { groupLabels, missingLabels, positionLabels } from "../../../../lib/kpi-v2-score.ts";
import { fetchMistakes, fetchPeerReviews } from "../../../../lib/kpi-v2-store.ts";
import { monthlyGroupScores } from "../../../../lib/mistake-log.ts";
import { loadSalesOverview } from "../../../../lib/kpi-v2-person-server.ts";
import { getTeachLogs } from "../../../../lib/kpi-v2-person-store.ts";
import { fetchAttempts, fetchPassRules, fetchSets } from "../../../../lib/exam-run-store.ts";
import { fetchAllWorkProjects } from "../../../../lib/work-projects-server-store.ts";
import { examHistoryRows, examSummary, taskReviewRows } from "../../../../lib/staff-record.ts";
import { getFlowerMonth } from "../../../../lib/flower-target-server.ts";
import { loadTeamTargets } from "../../../../lib/team-targets-server.ts";
import { loadEventAttendance } from "../../../../lib/event-attendance-server.ts";
import { GAMES, pace, type Game } from "../../../../lib/team-targets.ts";
import { StaffRecordView, type RecordPerson } from "../../../../components/StaffRecordView.tsx";

// ภาพรวมคะแนนทั้งทีม — หน้าเดียวที่เริ่มจากทั้งร้าน แล้วกดเจาะลงไปได้ทุกชั้น:
//   ทั้งทีม (หน้านี้) → รายคน (?staff=) → รายหมวด (#anchor ใน StaffRecordView) → หน้าต้นทางของรายการ
//   เป้าส่วนรวม → ?view=sales | ?view=events → หน้าต้นทาง
// ทุกตัวเลขมาจากตัวคิดเดิมของแต่ละหมวด หน้านี้ไม่คิดคะแนนเอง และไม่แสดงเงินเดือน

export const dynamic = "force-dynamic";

type Params = { period?: string; staff?: string; view?: string; sort?: string; branch?: string };
type PageProps = { searchParams?: Promise<Params> };

const BRANCH_LABEL: Record<string, string> = { bangkae: "บางแค", senafest: "เสนาเฟสท์", online: "ออนไลน์" };
const GAME_LABEL: Record<Game, string> = { pokemon: "Pokémon", lorcana: "Lorcana", riftbound: "Riftbound", monsnatch: "Monsnatch" };
const SORTS = [
  { key: "kpi", label: "KPI รวม" },
  { key: "sales", label: "ยอดขาย" },
  { key: "exam", label: "สอบ" },
  { key: "mistake", label: "ความผิด SOP" },
  { key: "peer", label: "360" },
  { key: "task", label: "งานที่มอบหมาย" },
  { key: "flower", label: "ดอกไม้" }
] as const;
type SortKey = (typeof SORTS)[number]["key"];

const baht = (n: number) => `${Math.round(n).toLocaleString("th-TH")} ฿`;
const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("th-TH", { maximumFractionDigits: 1 });
const daysIn = (period: string) => { const [y, m] = period.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
function monthLabel(period: string) {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
}
function qs(base: Params, patch: Params) {
  const merged = { ...base, ...patch };
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(merged)) if (value) out.set(key, value);
  const text = out.toString();
  return text ? `/admin/scores?${text}` : "/admin/scores";
}

type Person = RecordPerson & { onRoster: boolean };
async function loadPeople(): Promise<Person[]> {
  const staff = await listStaff().catch(() => []);
  return staff
    .filter((p) => p.active && p.code && (p.onRoster || p.onSchedule))
    .map((p) => ({ code: p.code, name: p.displayName || p.name || p.code, branch: p.branch, position: p.position, fullTime: p.employmentType === "full_time", onRoster: Boolean(p.onRoster) }));
}

export default async function ScoresPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) redirect("/admin");
  const params = searchParams ? await searchParams : {};
  const today = formatWorkDate();
  const period = isPeriod(params.period) ? params.period : today.slice(0, 7);
  const base: Params = { period };
  const people = await loadPeople();

  const wanted = (params.staff || "").trim().toLowerCase();
  const person = wanted ? people.find((p) => p.code.toLowerCase() === wanted) || people.find((p) => p.name.toLowerCase() === wanted) : undefined;

  if (person) {
    return (
      <main className="page staff-record scores">
        <Crumbs trail={[{ href: qs(base, {}), label: "ภาพรวมทั้งทีม" }]} here={person.name} />
        <section className="board-hero">
          <div>
            <p className="eyebrow">คะแนนรายคน · {monthLabel(period)}</p>
            <h2>{person.name}</h2>
            <p>{BRANCH_LABEL[person.branch] || person.branch} · {person.fullTime ? "Full time" : "Part time"}{person.position ? ` · ตำแหน่ง${positionLabels[person.position]}` : ""} · กดที่หมวดเพื่อดูรายการที่ประกอบเป็นคะแนน แล้วกดต่อไปหน้าต้นทางได้</p>
          </div>
        </section>
        <Suspense fallback={<p className="sop-loading-label">กำลังโหลดส่วนที่ช่วยเป้ารวม…</p>}>
          <PersonShare person={person} period={period} />
        </Suspense>
        <StaffRecordView person={person} period={period} today={today} mode="owner" canEdit />
      </main>
    );
  }

  if (params.view === "sales" || params.view === "events") {
    return (
      <main className="page staff-record scores">
        <Crumbs trail={[{ href: qs(base, {}), label: "ภาพรวมทั้งทีม" }]} here={params.view === "sales" ? "ยอดขายทั้งร้าน" : "คนเข้ากิจกรรม"} />
        <Suspense fallback={<p className="sop-loading-label">กำลังโหลด…</p>}>
          {params.view === "sales" ? <SalesView period={period} today={today} people={people} /> : <EventsView period={period} today={today} />}
        </Suspense>
      </main>
    );
  }

  const sort: SortKey = SORTS.some((s) => s.key === params.sort) ? (params.sort as SortKey) : "kpi";
  const branch = params.branch === "bangkae" || params.branch === "senafest" ? params.branch : "";
  const view: Params = { period, sort: sort === "kpi" ? undefined : sort, branch: branch || undefined };

  return (
    <main className="page staff-record scores">
      <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">คะแนนทีม · เจ้าของ</p>
          <h2>ภาพรวมคะแนนทั้งทีม</h2>
          <p>{monthLabel(period)} · เริ่มจากทั้งร้าน กดที่คนหรือที่ตัวเลขเพื่อดูลึกลงไปจนถึงรายการต้นทาง</p>
        </div>
        <form className="owner-ops__date">
          <label>เดือน<input type="month" name="period" defaultValue={period} max={today.slice(0, 7)} /></label>
          {branch ? <input type="hidden" name="branch" value={branch} /> : null}
          {sort !== "kpi" ? <input type="hidden" name="sort" value={sort} /> : null}
          <button type="submit">ดู</button>
        </form>
      </section>

      <section className="sr-sec" id="shared">
        <p className="eyebrow">เป้าส่วนรวม</p>
        <h3>ทั้งร้านทำได้ถึงไหนแล้ว</h3>
        <Suspense fallback={<p className="sop-loading-label">กำลังโหลดเป้าส่วนรวม…</p>}>
          <SharedTargets period={period} today={today} base={base} />
        </Suspense>
      </section>

      <section className="sr-sec" id="people">
        <p className="eyebrow">รายคน</p>
        <h3>คะแนนของแต่ละคน</h3>
        <nav className="scores-chips" aria-label="สาขา">
          {[{ key: "", label: "ทุกสาขา" }, { key: "bangkae", label: "บางแค" }, { key: "senafest", label: "เสนาเฟสท์" }].map((b) => (
            <Link key={b.key || "all"} href={qs(view, { branch: b.key || undefined })} aria-current={branch === b.key ? "page" : undefined}>{b.label}</Link>
          ))}
        </nav>
        <nav className="scores-chips" aria-label="เรียงตาม">
          <span>เรียงตาม</span>
          {SORTS.map((s) => (
            <Link key={s.key} href={qs(view, { sort: s.key === "kpi" ? undefined : s.key })} aria-current={sort === s.key ? "page" : undefined}>{s.label}</Link>
          ))}
        </nav>
        <Suspense fallback={<p className="sop-loading-label">กำลังโหลดคะแนนรายคน…</p>}>
          <PeopleBoard period={period} today={today} people={branch ? people.filter((p) => p.branch === branch) : people} sort={sort} base={base} />
        </Suspense>
      </section>
    </main>
  );
}

function Crumbs({ trail, here }: { trail: Array<{ href: string; label: string }>; here: string }) {
  return (
    <nav className="scores-crumbs" aria-label="ตำแหน่งในหน้า">
      <Link href="/admin">แอดมิน</Link>
      {trail.map((step) => <Link key={step.href} href={step.href}>{step.label}</Link>)}
      <span aria-current="page">{here}</span>
    </nav>
  );
}

/** ช่องตัวเลขหนึ่งช่อง — กดได้เสมอ ไปยังรายการที่ประกอบเป็นเลขนั้น */
function Stat({ href, label, value, note, tone }: { href: string; label: string; value: string; note?: string; tone?: "ok" | "bad" | "wait" }) {
  return (
    <Link href={href} className={tone ? `is-${tone}` : undefined}>
      <span>{label}</span>
      <b>{value}</b>
      {note ? <small>{note}</small> : null}
    </Link>
  );
}

// ───────────────────────── เป้าส่วนรวม ─────────────────────────

async function SharedTargets({ period, today, base }: { period: string; today: string; base: Params }) {
  const [team, events, flowers] = await Promise.all([
    loadTeamTargets(period).catch(() => null),
    loadEventAttendance(period, today).catch(() => null),
    getFlowerMonth(period).catch(() => null)
  ]);
  const days = daysIn(period);
  const day = today.startsWith(period) ? Number(today.slice(8, 10)) : days;

  const target = team?.targets?.revenueTarget || 0;
  const amount = team ? (team.targets?.targetBasis === "product_only" ? team.progress.product : team.progress.store) : 0;
  const run = pace(amount, target, day, days);
  const verdicts = events?.verdicts || [];
  const flowerDone = flowers ? flowers.leaderboard.filter((row) => flowers.targetPetals > 0 && row.netPetals >= flowers.targetPetals).length : 0;

  return (
    <>
      <div className="sr-stats scores-shared">
        {team ? (
          target > 0 ? (
            <Stat
              href={qs(base, { view: "sales" })}
              label={team.targets?.targetBasis === "product_only" ? "ยอดขายสินค้า" : "ยอดขายทั้งร้าน"}
              value={`${one(run.percent ?? 0)}%`}
              note={`${baht(amount)} จากเป้า ${baht(target)} · ${day >= days ? "จบเดือนแล้ว" : run.forecast >= target ? "ทันแผน" : `ช้ากว่าแผน ต้องได้วันละ ${baht(run.neededPerDay ?? 0)}`}`}
              tone={day >= days ? (amount >= target ? "ok" : "bad") : run.forecast >= target ? "ok" : "bad"}
            />
          ) : (
            <Stat href="/admin/team-targets" label="ยอดขายทั้งร้าน" value={baht(amount)} note="ยังไม่ได้ตั้งเป้าเดือนนี้ กดเพื่อไปตั้ง" tone="wait" />
          )
        ) : (
          <Stat href="/admin/team-targets" label="ยอดขายทั้งร้าน" value="โหลดไม่ได้" note="ดึงยอดจาก StoreHub ไม่สำเร็จ ลองเปิดหน้าเป้าทีม" tone="wait" />
        )}
        {team ? (["bangkae", "senafest", "online"] as const).map((key) => (
          <Stat key={key} href={qs(base, { view: "sales" })} label={`ยอด${BRANCH_LABEL[key]}`} value={baht(team.progress.branches[key])} note={amount > 0 ? `${one((team.progress.branches[key] / Math.max(1, team.progress.store)) * 100)}% ของทั้งร้าน` : undefined} />
        )) : null}
        {flowers ? (
          <Stat href="/admin/flower-target" label="ดอกไม้" value={flowers.targetPetals > 0 ? `${flowerDone}/${flowers.leaderboard.length} คน` : "ยังไม่ได้ตั้งเป้า"} note={flowers.targetPetals > 0 ? `ถึงเป้า ${flowers.targetPetals.toLocaleString("th-TH")} กลีบต่อคน` : "กดเพื่อไปตั้งเป้าดอกไม้"} tone={flowers.targetPetals > 0 ? undefined : "wait"} />
        ) : null}
      </div>

      <div className="sr-stats scores-shared">
        {events ? (
          verdicts.length ? verdicts.map((v) => (
            <Stat
              key={v.game}
              href={qs(base, { view: "events" })}
              label={`คนเข้ากิจกรรม ${GAME_LABEL[v.game]}`}
              value={v.status === "no_target" ? `${v.total.toLocaleString("th-TH")} คน` : `${v.weeksPassed}/${v.passWeeks} สัปดาห์`}
              note={v.status === "no_target" ? "ยังไม่ได้ตั้งเป้า" : `เฉลี่ย ${one(v.average)} คนต่อสัปดาห์ เป้า ${v.target} · ${v.status === "passed" ? "ผ่านแล้ว" : v.status === "failed" ? "ไม่ผ่านเดือนนี้" : "ยังลุ้นได้"}`}
              tone={v.status === "passed" ? "ok" : v.status === "failed" ? "bad" : v.status === "no_target" ? "wait" : undefined}
            />
          )) : <Stat href="/admin/event-attendance" label="คนเข้ากิจกรรม" value="ยังไม่มีข้อมูล" note="ยังไม่มีรายการของเดือนนี้" tone="wait" />
        ) : (
          <Stat href="/admin/event-attendance" label="คนเข้ากิจกรรม" value="โหลดไม่ได้" note="เปิดหน้าคนเข้ากิจกรรมเพื่อดูสาเหตุ" tone="wait" />
        )}
      </div>
    </>
  );
}

async function SalesView({ period, today, people }: { period: string; today: string; people: Person[] }) {
  const [team, overview] = await Promise.all([loadTeamTargets(period).catch(() => null), loadSalesOverview(period).catch(() => null)]);
  const days = daysIn(period);
  const day = today.startsWith(period) ? Number(today.slice(8, 10)) : days;
  const target = team?.targets?.revenueTarget || 0;
  const productOnly = team?.targets?.targetBasis === "product_only";
  const amount = team ? (productOnly ? team.progress.product : team.progress.store) : 0;
  const daily = team ? Object.entries(team.progress.daily).sort(([a], [b]) => (a < b ? 1 : -1)) : [];
  const sellers = overview
    ? people.map((p) => ({ p, sold: overview.sales[p.code] || 0, target: overview.people[p.code]?.target })).filter((row) => row.sold > 0 || row.target).sort((a, b) => b.sold - a.sold)
    : [];
  const sellerTotal = sellers.reduce((sum, row) => sum + row.sold, 0);

  return (
    <>
      <section className="board-hero">
        <div>
          <p className="eyebrow">เป้าส่วนรวม · {monthLabel(period)}</p>
          <h2>{productOnly ? "ยอดขายสินค้า" : "ยอดขายทั้งร้าน"}</h2>
          <p>{team ? `${baht(amount)}${target > 0 ? ` จากเป้า ${baht(target)} (${one(pace(amount, target, day, days).percent ?? 0)}%)` : " · ยังไม่ได้ตั้งเป้า"}` : "ดึงยอดจาก StoreHub ไม่สำเร็จ"}</p>
        </div>
        <div className="hero-actions"><Link href="/admin/team-targets" className="btn-soft">ตั้งเป้าทีม</Link></div>
      </section>

      {team ? (
        <section className="sr-sec">
          <p className="eyebrow">แยกตามสาขา</p>
          <h3>ยอดมาจากที่ไหน</h3>
          <ul className="sr-rows">
            {(["bangkae", "senafest", "online"] as const).map((key) => (
              <li key={key}><div><strong>{BRANCH_LABEL[key]}</strong><small>{one((team.progress.branches[key] / Math.max(1, team.progress.store)) * 100)}% ของทั้งร้าน</small></div><span className="sr-score is-inline">{baht(team.progress.branches[key])}</span></li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="sr-sec">
        <p className="eyebrow">แยกตามคน</p>
        <h3>ใครขายได้เท่าไร</h3>
        {overview ? (
          sellers.length ? (
            <ul className="sr-rows">
              {sellers.map(({ p, sold, target: own }) => (
                <li key={p.code}>
                  <div>
                    <Link href={`/admin/sales-breakdown?period=${period}#p-${encodeURIComponent(p.code)}`}><strong>{p.name}</strong></Link>
                    <small>{own ? `เป้าของตัวเอง ${baht(own)} · ทำได้ ${one((sold / own) * 100)}%` : "ยังไม่มีเป้าของตัวเอง"} · {one((sold / Math.max(1, sellerTotal)) * 100)}% ของยอดที่ระบุคนขาย</small>
                  </div>
                  <span className={`sr-score is-inline${own ? (sold >= own ? " is-ok" : "") : ""}`}>{baht(sold)}</span>
                </li>
              ))}
              {overview.unnamed > 0 ? (
                <li><div><Link href={`/admin/sales-breakdown?period=${period}#p-unnamed`}><strong>บิลที่ไม่ได้ระบุคนขาย</strong></Link><small>กดเพื่อดูว่าเป็นบิลไหน</small></div><span className="sr-score is-inline is-wait">{baht(overview.unnamed)}</span></li>
              ) : null}
            </ul>
          ) : <p className="sr-empty">เดือนนี้ยังไม่มียอดขายที่ระบุคนขาย</p>
        ) : <p className="sr-empty">ดึงยอดรายคนจาก StoreHub ไม่สำเร็จ ดูที่ <Link href={`/admin/sales-breakdown?period=${period}`}>ยอดขายรายคน</Link></p>}
      </section>

      {daily.length ? (
        <section className="sr-sec">
          <p className="eyebrow">แยกตามวัน</p>
          <h3>ยอดแต่ละวัน</h3>
          <ul className="sr-rows">
            {daily.map(([date, row]) => (
              <li key={date}><div><strong>{new Date(`${date}T00:00:00Z`).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</strong><small>สินค้า {baht(row.product)} · ค่ากิจกรรม {baht(row.event)}</small></div><span className="sr-score is-inline">{baht(productOnly ? row.product : row.store)}</span></li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

async function EventsView({ period, today }: { period: string; today: string }) {
  const events = await loadEventAttendance(period, today).catch(() => null);
  return (
    <>
      <section className="board-hero">
        <div>
          <p className="eyebrow">เป้าส่วนรวม · {monthLabel(period)}</p>
          <h2>คนเข้ากิจกรรม</h2>
          <p>นับเป็นรายสัปดาห์ต่อเกม ผ่านเมื่อจำนวนสัปดาห์ที่ถึงเป้าครบตามที่ตั้งไว้</p>
        </div>
        <div className="hero-actions"><Link href="/admin/event-attendance" className="btn-soft">ปฏิทินรายวัน + รายชื่อ</Link></div>
      </section>
      {events ? (
        GAMES.map((game) => {
          const verdict = events.verdicts.find((v) => v.game === game);
          const weeks = events.weeks.filter((w) => w.month === period && !w.future);
          if (!verdict && !weeks.some((w) => (w.played[game] || 0) + (w.web[game] || 0) + (w.store[game] || 0) > 0)) return null;
          return (
            <section className="sr-sec" key={game}>
              <p className="eyebrow">{GAME_LABEL[game]}</p>
              <h3>{verdict && verdict.status !== "no_target" ? `ถึงเป้า ${verdict.weeksPassed} จาก ${verdict.passWeeks} สัปดาห์ที่ต้องผ่าน · เป้า ${verdict.target} คนต่อสัปดาห์` : "ยังไม่ได้ตั้งเป้าเกมนี้"}</h3>
              <ul className="sr-rows">
                {weeks.map((w) => (
                  <li key={w.monday}>
                    <div>
                      <strong>สัปดาห์ {new Date(`${w.monday}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" })}{w.inProgress ? " (ยังไม่จบ)" : ""}</strong>
                      <small>สมัครผ่านเว็บ {w.web[game] || 0} · จ่ายหน้าร้าน {w.store[game] || 0}</small>
                    </div>
                    <span className="sr-score is-inline">มาเล่นจริง {w.played[game] || 0}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      ) : <p className="sr-empty">โหลดข้อมูลคนเข้ากิจกรรมไม่สำเร็จ เปิดดูที่ <Link href="/admin/event-attendance">หน้าคนเข้ากิจกรรม</Link></p>}
    </>
  );
}

// ───────────────────────── รายคน ─────────────────────────

async function PeopleBoard({ period, today, people, sort, base }: { period: string; today: string; people: Person[]; sort: SortKey; base: Params }) {
  const [kpi, mistakes, reviews, sales, sets, attempts, rules, projects, flowers] = await Promise.all([
    monthlyKpiV2(period).catch(() => null),
    fetchMistakes().catch(() => null),
    fetchPeerReviews(period).catch(() => null),
    loadSalesOverview(period).catch(() => null),
    fetchSets().catch(() => null),
    fetchAttempts().catch(() => null),
    fetchPassRules().catch(() => null),
    fetchAllWorkProjects().catch(() => null),
    getFlowerMonth(period).catch(() => null)
  ]);
  const now = Date.now();

  const rows = people.map((p) => {
    const k = kpi?.find((row) => row.person.code === p.code);
    const groups = mistakes ? monthlyGroupScores(mistakes, p.code, period) : null;
    const mistakeCount = groups ? groups.reduce((sum, g) => sum + g.records, 0) : null;
    const mistakeLost = groups ? groups.reduce((sum, g) => sum + g.deducted, 0) : null;
    const peer = reviews ? scorePeerReviews(reviews, p.code) : null;
    const peerScore = peer && peer.raters >= MIN_RATERS_TO_SHOW ? peer.score : null;
    const sold = sales ? sales.sales[p.code] || 0 : null;
    const ownTarget = sales?.people[p.code]?.target;
    const exams = sets && attempts && rules ? examHistoryRows(sets, attempts, rules, p.code, now) : null;
    const exam = exams ? examSummary(exams) : null;
    const tasks = projects ? taskReviewRows(projects, p.code).filter((row) => row.month === period) : null;
    const taskPoints = tasks ? tasks.reduce((sum, row) => sum + row.points, 0) : null;
    const flower = flowers ? flowers.leaderboard.find((row) => row.staffCode === p.code) : undefined;
    return { p, k, mistakeCount, mistakeLost, peer, peerScore, sold, ownTarget, exam, tasks, taskPoints, flower };
  });

  const value: Record<SortKey, (row: (typeof rows)[number]) => number | null> = {
    kpi: (row) => row.k?.total ?? null,
    sales: (row) => row.sold,
    exam: (row) => row.exam?.latest ?? null,
    // ความผิดน้อย = ดี จึงกลับด้านให้คนที่โดนหักน้อยสุดอยู่บน
    mistake: (row) => (row.mistakeLost === null ? null : -row.mistakeLost),
    peer: (row) => row.peerScore,
    task: (row) => row.taskPoints,
    flower: (row) => row.flower?.netPetals ?? null
  };
  const ranked = [...rows].sort((a, b) => {
    const x = value[sort](a), y = value[sort](b);
    if (x === null && y === null) return a.p.name.localeCompare(b.p.name, "th");
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  });

  const scored = rows.filter((row) => typeof row.k?.total === "number");
  const average = scored.length ? scored.reduce((sum, row) => sum + (row.k!.total as number), 0) / scored.length : null;
  const warned = rows.filter((row) => row.k?.band === "เตือน");
  const noData = rows.filter((row) => row.p.onRoster && (!row.k || row.k.total === null));
  const groupsOf = [
    { title: "Full time", list: ranked.filter((row) => row.p.onRoster && row.p.fullTime) },
    { title: "Part time", list: ranked.filter((row) => row.p.onRoster && !row.p.fullTime) },
    { title: "ลงกะช่วยงาน ไม่คิด KPI", list: ranked.filter((row) => !row.p.onRoster) }
  ].filter((g) => g.list.length);

  if (!people.length) return <p className="sr-empty">ไม่มีพนักงานในสาขานี้</p>;

  return (
    <>
      <div className="sr-stats scores-summary">
        <Stat href={`/admin/kpi-v2?period=${period}`} label="KPI เฉลี่ยทั้งทีม" value={average === null ? "ยังไม่มีคะแนน" : one(average)} note={`${scored.length} จาก ${rows.filter((row) => row.p.onRoster).length} คนมีคะแนนแล้ว`} tone={average === null ? "wait" : undefined} />
        <Stat href={`/admin/kpi-v2?period=${period}`} label="ต่ำกว่าเกณฑ์ผ่าน" value={`${warned.length} คน`} note={warned.length ? warned.map((row) => row.p.name).join(" · ") : "ไม่มีใครต่ำกว่า 50"} tone={warned.length ? "bad" : "ok"} />
        <Stat href={`/admin/kpi-v2?period=${period}`} label="ยังคิดคะแนนไม่ได้" value={`${noData.length} คน`} note={noData.length ? noData.map((row) => row.p.name).join(" · ") : "ข้อมูลครบทุกคน"} tone={noData.length ? "wait" : "ok"} />
      </div>

      {groupsOf.map((group) => (
        <div className="scores-group" key={group.title}>
          <h4>{group.title} <small>{group.list.length} คน</small></h4>
          <ul className="scores-people">
            {group.list.map(({ p, k, mistakeCount, mistakeLost, peer, peerScore, sold, ownTarget, exam, tasks, taskPoints, flower }, index) => {
              const self = qs(base, { staff: p.code });
              return (
                <li key={p.code}>
                  <Link href={self} className="scores-person">
                    <span className="scores-rank">{index + 1}</span>
                    <span className="scores-name"><strong>{p.name}</strong><small>{BRANCH_LABEL[p.branch] || p.branch}{p.position ? ` · ${positionLabels[p.position]}` : ""}</small></span>
                    <span className="scores-open">ดูทั้งหมดของคนนี้</span>
                  </Link>
                  <div className="sr-stats">
                    <Stat
                      href={`${self}#kpi`}
                      label="KPI รวม"
                      value={!p.onRoster ? "ไม่อยู่ในรอบ KPI" : k?.total == null ? "ยังไม่มีคะแนน" : one(k.total)}
                      note={!p.onRoster ? "ลงกะช่วยงาน ไม่ได้คิด KPI" : k?.total == null ? (k?.missing.length ? `ขาด: ${k.missing.map((part) => missingLabels[part]).join(", ")}` : "ยังไม่มีข้อมูลเดือนนี้") : `${k.earned === null ? "" : `เก็บได้ ${one(k.earned)} จาก ${k.counted} คะแนน · `}${k.band || ""}${k.trial ? " · รอบทดลอง" : ""}${k.capped ? " · ติดเพดาน" : ""}`}
                      tone={!p.onRoster || k?.total == null ? "wait" : k.band === "เตือน" ? "bad" : k.band === "incentive" ? "ok" : undefined}
                    />
                    {k ? k.groups.filter((g) => g.weight > 0).map((g) => (
                      <Stat key={g.group} href={`${self}#${g.group === "basic" ? "mistake" : g.group === "advanced" ? "task" : g.group === "revenue" ? "sales" : "peer"}`} label={groupLabels[g.group]} value={g.points === null ? "ยังไม่มีข้อมูล" : `${one(g.points)} จาก ${g.weight}`} note={g.points === null ? `สัดส่วน ${g.weight} คะแนน` : `คะแนนหมวด ${one(g.score!)} จาก 100`} tone={g.points === null ? "wait" : undefined} />
                    )) : null}
                    <Stat href={`${self}#sales`} label="ยอดขาย" value={sold === null ? "โหลดไม่ได้" : baht(sold)} note={sold === null ? "ดึงจาก StoreHub ไม่สำเร็จ" : ownTarget ? `เป้า ${baht(ownTarget)} · ${one((sold / ownTarget) * 100)}%` : "ยังไม่มีเป้าของตัวเอง"} tone={sold === null ? "wait" : ownTarget && sold >= ownTarget ? "ok" : undefined} />
                    <Stat href={`${self}#exam`} label="สอบข้อเขียน" value={!exam ? "โหลดไม่ได้" : exam.latest === null ? (exam.taken ? "รอตรวจ" : "ยังไม่เคยสอบ") : `${one(exam.latest)}%`} note={exam && exam.graded ? `ล่าสุด · ผ่าน ${exam.passed} จาก ${exam.graded} ครั้ง` : undefined} tone={!exam || exam.latest === null ? "wait" : undefined} />
                    <Stat href={`${self}#mistake`} label="ความผิด SOP" value={mistakeCount === null ? "โหลดไม่ได้" : `${mistakeCount} ครั้ง`} note={mistakeLost ? `หัก ${one(mistakeLost)} คะแนน` : mistakeCount === 0 ? "ไม่มีบันทึกเดือนนี้" : undefined} tone={mistakeCount === null ? "wait" : mistakeCount ? "bad" : "ok"} />
                    <Stat href={`${self}#peer`} label="ประเมิน 360" value={peerScore === null ? "ยังไม่ครบ" : one(peerScore)} note={peer ? `${peer.raters} คนประเมิน${peer.raters < MIN_RATERS_TO_SHOW ? ` ต้องมีอย่างน้อย ${MIN_RATERS_TO_SHOW}` : ""}` : undefined} tone={peerScore === null ? "wait" : undefined} />
                    <Stat href={`${self}#task`} label="งานที่มอบหมาย" value={tasks === null ? "โหลดไม่ได้" : tasks.length ? `${taskPoints! > 0 ? "+" : ""}${one(taskPoints!)}` : "ยังไม่มีผลตรวจ"} note={tasks?.length ? `ตรวจแล้ว ${tasks.length} งาน` : undefined} tone={tasks === null || !tasks.length ? "wait" : taskPoints! < 0 ? "bad" : undefined} />
                    <Stat href={`/flowers?month=${period}&staff=${encodeURIComponent(p.code)}`} label="ดอกไม้" value={flower ? `${flower.netPetals.toLocaleString("th-TH")} กลีบ` : "ไม่อยู่ในรอบ"} note={flower && flowers && flowers.targetPetals > 0 ? `เป้า ${flowers.targetPetals.toLocaleString("th-TH")} · อันดับ ${flower.rank}` : undefined} tone={flower && flowers && flowers.targetPetals > 0 && flower.netPetals >= flowers.targetPetals ? "ok" : undefined} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

/** ส่วนที่คนนี้ช่วยเป้ารวมของร้าน — วางเหนือคะแนนส่วนตัวในหน้ารายคน */
async function PersonShare({ person, period }: { person: Person; period: string }) {
  const [sales, flowers, teach] = await Promise.all([
    loadSalesOverview(period).catch(() => null),
    getFlowerMonth(period).catch(() => null),
    getTeachLogs(period).catch(() => null)
  ]);
  const sold = sales ? sales.sales[person.code] || 0 : null;
  const named = sales ? Object.values(sales.sales).reduce((sum, n) => sum + n, 0) : 0;
  const flower = flowers?.leaderboard.find((row) => row.staffCode === person.code);
  const taught = teach ? teach.filter((log) => log.staffCode === person.code) : null;
  return (
    <section className="sr-sec" id="shared">
      <p className="eyebrow">ช่วยเป้ารวม</p>
      <h3>ส่วนของคนนี้ในเป้าของร้าน</h3>
      <div className="sr-stats">
        <Stat href={`/admin/sales-breakdown?period=${period}#p-${encodeURIComponent(person.code)}`} label="ยอดขายที่ระบุชื่อ" value={sold === null ? "โหลดไม่ได้" : baht(sold)} note={sold === null ? "ดึงจาก StoreHub ไม่สำเร็จ" : `${one((sold / Math.max(1, named)) * 100)}% ของยอดที่ระบุคนขายทั้งร้าน ${baht(named)}`} tone={sold === null ? "wait" : undefined} />
        <Stat href={`/flowers?month=${period}&staff=${encodeURIComponent(person.code)}`} label="ดอกไม้" value={flower ? `${flower.netPetals.toLocaleString("th-TH")} กลีบ` : "ไม่อยู่ในรอบ"} note={flower && flowers ? `อันดับ ${flower.rank} จาก ${flowers.leaderboard.length} คน` : undefined} />
        <Stat href={`/admin/teach-log?period=${period}`} label="สอนเกมลูกค้า" value={taught === null ? "โหลดไม่ได้" : `${taught.reduce((sum, log) => sum + (Number(log.customers) || 0), 0)} คน`} note={taught ? `${taught.length} ครั้งในเดือนนี้` : undefined} tone={taught === null ? "wait" : undefined} />
      </div>
    </section>
  );
}
