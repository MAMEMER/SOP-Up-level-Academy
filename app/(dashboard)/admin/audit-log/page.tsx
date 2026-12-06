import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { filterRows, peopleIn, type AuditAlert, type AuditRow } from "../../../../lib/audit-log.ts";
import { getAuditAlerts, getAuditRows, markAlertSeen } from "../../../../lib/audit-log-server.ts";

// log แอดมิน — ใครกดอะไร ที่หน้าไหน สำเร็จหรือ error (เฉพาะเจ้าของ)
// แหล่ง: uplevelguild.com (ทุก API แอดมิน) + guild.uplevelguild.com (EXP/เหรียญ/อนุมัติ)
// แจ้งเตือนผิดปกติมาจาก cron ฝั่ง uplevelguild.com ทุก 10 นาที

export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<{ days?: string; who?: string; only?: string; q?: string; src?: string }> };

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_OPTIONS = [1, 7, 30] as const;

function when(ms: number): string {
  return new Date(ms).toLocaleString("th-TH", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok"
  });
}

async function seenAction(formData: FormData) {
  "use server";
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) redirect("/admin");
  const id = String(formData.get("id") || "");
  if (id) await markAlertSeen(id, user.actualEmail);
  revalidatePath("/admin/audit-log");
  revalidatePath("/admin");
}

function AlertItem({ a }: { a: AuditAlert }) {
  return (
    <li className={`audit-alert${a.severity === "error" ? " is-error" : ""}${a.seen ? " is-seen" : ""}`}>
      <div className="audit-alert__body">
        <strong>{a.title}</strong>
        {a.lines.map((line, i) => <span key={i}>{line}</span>)}
        <small>{when(a.at)}{a.seen ? ` · ตรวจแล้วโดย ${a.seenBy.split("@")[0]}` : ""}</small>
      </div>
      {a.seen ? null : (
        <form action={seenAction}>
          <input type="hidden" name="id" value={a.id} />
          <button type="submit" className="audit-seen-btn">ตรวจแล้ว</button>
        </form>
      )}
    </li>
  );
}

function RowItem({ r }: { r: AuditRow }) {
  return (
    <li className={r.ok ? undefined : "is-fail"}>
      <details>
        <summary>
          <span className="audit-row__time">{when(r.at)}</span>
          <span className="audit-row__main">
            <strong>{r.who}</strong>
            <span>{r.label}</span>
            {r.target ? <small>{r.target}</small> : r.details && r.source === "guild" ? <small>{r.details}</small> : null}
          </span>
          <span className={`audit-pill${r.ok ? "" : " is-fail"}`}>{r.ok ? "สำเร็จ" : r.status === 403 || r.status === 401 ? "ไม่มีสิทธิ์" : "ไม่สำเร็จ"}</span>
        </summary>
        <dl className="audit-row__more">
          {r.error ? (<><dt>error</dt><dd>{r.error}</dd></>) : null}
          <dt>บัญชี</dt><dd>{r.admin || "-"}</dd>
          <dt>ที่มา</dt><dd>{r.source === "web" ? "uplevelguild.com" : "guild.uplevelguild.com"}{r.page ? ` · ${r.page}` : ""}</dd>
          {r.details ? (<><dt>สรุป</dt><dd>{r.details}</dd></>) : null}
          {r.request ? (<><dt>ข้อมูลที่ส่ง</dt><dd><code>{r.request}</code></dd></>) : null}
          {r.ip ? (<><dt>IP</dt><dd>{r.ip}</dd></>) : null}
        </dl>
      </details>
    </li>
  );
}

export default async function AuditLogPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (!isOwner(user.actualEmail)) redirect("/admin");
  const params = (await searchParams) || {};
  const days = DAY_OPTIONS.includes(Number(params.days) as 1 | 7 | 30) ? Number(params.days) : 7;
  const only = params.only === "fail" ? "fail" : "all";
  const src = params.src === "web" || params.src === "guild" ? params.src : "";
  const who = params.who || "";
  const q = params.q || "";
  const now = Date.now();

  let rows: AuditRow[] = [];
  let alerts: AuditAlert[] = [];
  let capped = false;
  let error = "";
  try {
    const [r, a] = await Promise.all([getAuditRows(now - days * DAY_MS, now), getAuditAlerts(now - 30 * DAY_MS)]);
    rows = r.rows;
    capped = r.capped;
    alerts = a;
  } catch (err) {
    error = err instanceof Error ? err.message : "โหลดข้อมูลไม่ได้";
  }

  const inSource = src ? rows.filter((r) => r.source === src) : rows;
  const shown = filterRows(inSource, { who, only, q });
  const people = peopleIn(inSource);
  const fails = inSource.filter((r) => !r.ok).length;
  const unseen = alerts.filter((a) => !a.seen);
  const seen = alerts.filter((a) => a.seen).slice(0, 10);

  const href = (over: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const next = { days, only, src, who, q, ...over };
    for (const [k, v] of Object.entries(next)) if (v !== "" && !(k === "only" && v === "all") && !(k === "days" && v === 7)) p.set(k, String(v));
    const s = p.toString();
    return `/admin/audit-log${s ? `?${s}` : ""}`;
  };

  return (
    <main className="page sdoc-page">
      <Link href="/admin" className="back-link">← ศูนย์รวมงานจัดการ</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">log แอดมิน · เฉพาะเจ้าของ</p>
          <h2>ใครกดอะไร ที่ไหน</h2>
          <p>ทุกครั้งที่แอดมิน/พนักงานบันทึกข้อมูลบน uplevelguild.com และงาน EXP/เหรียญ/อนุมัติในเว็บกิลด์ · กดแต่ละแถวเพื่อดูรายละเอียด</p>
        </div>
      </section>

      {error ? (
        <section className="sdoc-section"><p className="sdoc-error">{error}</p></section>
      ) : null}

      <section className="sdoc-section">
        <p className="eyebrow">รายการผิดปกติ {unseen.length ? `· ยังไม่ตรวจ ${unseen.length}` : ""}</p>
        {unseen.length ? (
          <ul className="audit-alerts">{unseen.map((a) => <AlertItem key={a.id} a={a} />)}</ul>
        ) : (
          <p className="sdoc-help">ยังไม่มีรายการผิดปกติที่ต้องตรวจ</p>
        )}
        {seen.length ? (
          <details className="audit-seen">
            <summary>ตรวจแล้ว {seen.length} รายการล่าสุด</summary>
            <ul className="audit-alerts">{seen.map((a) => <AlertItem key={a.id} a={a} />)}</ul>
          </details>
        ) : null}
        <p className="sdoc-hint">ระบบเช็คทุก 10 นาที: แก้ข้อมูลตอนร้านปิด (00–07 น.) · ลบ/ยกเลิกรัวๆ · ยืนยันเงินถี่ผิดปกติ · บัญชีกลางทำรายการเงิน · ลดราคา ≥50% · พยายามเข้าหน้าที่ไม่มีสิทธิ์ · ระบบ error ซ้ำ — แจ้งทาง Telegram ด้วย</p>
      </section>

      <nav className="stock-loss-tabs" aria-label="ช่วงเวลา">
        {DAY_OPTIONS.map((d) => (
          <Link key={d} href={href({ days: d })} className={d === days ? "is-active" : undefined} aria-current={d === days ? "page" : undefined}>
            {d === 1 ? "24 ชม." : `${d} วัน`}
          </Link>
        ))}
        <Link href={href({ only: only === "fail" ? "all" : "fail" })} className={only === "fail" ? "is-active" : undefined}>
          เฉพาะที่ไม่สำเร็จ ({fails})
        </Link>
      </nav>
      <nav className="stock-loss-tabs" aria-label="เว็บ">
        {[["", "ทุกเว็บ"], ["web", "uplevelguild.com"], ["guild", "เว็บกิลด์"]].map(([k, label]) => (
          <Link key={k} href={href({ src: k })} className={k === src ? "is-active" : undefined}>{label}</Link>
        ))}
      </nav>
      <nav className="stock-loss-tabs" aria-label="รายคน">
        <Link href={href({ who: "" })} className={!who ? "is-active" : undefined}>ทุกคน ({inSource.length})</Link>
        {people.map((p) => (
          <Link key={p.admin} href={href({ who: p.admin })} className={who === p.admin ? "is-active" : undefined}>
            {p.who} ({p.count}{p.fails ? ` · พลาด ${p.fails}` : ""})
          </Link>
        ))}
      </nav>
      <form method="get" className="stock-loss-range">
        <input type="hidden" name="days" value={days} />
        {only === "fail" ? <input type="hidden" name="only" value="fail" /> : null}
        {src ? <input type="hidden" name="src" value={src} /> : null}
        {who ? <input type="hidden" name="who" value={who} /> : null}
        <label>
          <span>ค้นหา (เบอร์ · ชื่อ · หน้า · error)</span>
          <input type="search" name="q" defaultValue={q} placeholder="เช่น 0812345678 หรือ ma7" />
        </label>
        <button type="submit" className="primary-action">ค้น</button>
      </form>

      <section className="sdoc-section">
        <p className="eyebrow">{shown.length} รายการ{capped ? " · แสดง 1,500 รายการล่าสุด เลือกช่วงสั้นลงเพื่อดูครบ" : ""}</p>
        {shown.length ? (
          <ul className="audit-rows">{shown.map((r) => <RowItem key={r.id} r={r} />)}</ul>
        ) : (
          <p className="sdoc-help">ไม่มีรายการในช่วงนี้</p>
        )}
      </section>
    </main>
  );
}
