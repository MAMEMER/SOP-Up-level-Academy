import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "../../../../lib/auth.ts";
import { isOwner } from "../../../../lib/owner.ts";
import { listStaff } from "../../../../lib/staff-store.ts";
import { formatWorkDate } from "../../../../lib/workflow-records.ts";
import { isPeriod } from "../../../../lib/peer-review.ts";
import { loadSalesOverview } from "../../../../lib/kpi-v2-person-server.ts";
import { personSales, shiftRoster } from "../../../../lib/sales-breakdown.ts";
import { SalesMethod, SalesPersonBlock, baht } from "../../../../components/SalesBreakdown.tsx";

// แตกยอดขายรายคน — ใครขายอะไรไปเท่าไรวันไหน + เป้าของแต่ละคนคิดมาจากอะไร (แชมป์สั่ง 22 ธ.ค. 69). เฉพาะเจ้าของ.

export const dynamic = "force-dynamic";

const monthFmt = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" });

export default async function SalesBreakdownPage({ searchParams }: { searchParams?: Promise<{ period?: string }> }) {
  const user = await requireUser();
  if (!isOwner(user.actualEmail) || user.isImpersonating) redirect("/admin");
  const params = searchParams ? await searchParams : {};
  const today = formatWorkDate();
  const period = isPeriod(params.period) ? params.period : today.slice(0, 7);
  const [staff, overview] = await Promise.all([listStaff().catch(() => []), loadSalesOverview(period).catch(() => null)]);

  const names = new Map(staff.filter((p) => p.code).map((p) => [p.code, p.displayName || p.name || p.code]));
  const codes = overview ? [...new Set([...Object.keys(overview.people), ...Object.keys(overview.sales)])] : [];
  const people = overview
    ? codes
        .map((code) => ({ code, name: names.get(code) || code, data: personSales({ code, period, today, shifts: overview.shifts, rows: overview.rows, buckets: overview.buckets, store: overview.store }) }))
        // คนนอก roster (เจ้าของ) ขึ้นเฉพาะเมื่อมีบิลในชื่อตัวเอง
        .filter((p) => p.data.shifts > 0 || p.data.sold > 0)
        .sort((a, b) => b.data.sold - a.data.sold)
    : [];
  const roster = overview ? shiftRoster(overview.shifts, period) : {};
  const unnamed = overview ? personSales({ code: null, period, shifts: [], rows: overview.rows, buckets: overview.buckets }) : null;
  const total = people.reduce((sum, p) => sum + p.data.sold, 0) + (unnamed?.sold || 0);

  return (
    <main className="page staff-record">
      <Link href="/admin" className="back-link">← กลับหน้าแอดมิน</Link>
      <section className="board-hero">
        <div>
          <p className="eyebrow">ยอดขายรายคน · เจ้าของ</p>
          <h2>ใครขายอะไร วันไหน</h2>
          <p>ยอดขายสินค้า {monthFmt.format(new Date(`${period}-01T00:00:00+07:00`))} แตกรายคน รายวัน รายสินค้า พร้อมที่มาของเป้าแต่ละคน ตัวเลขชุดเดียวกับที่ใช้คิด KPI</p>
        </div>
      </section>
      <form className="sr-month">
        <label>เดือน<input type="month" name="period" defaultValue={period} max={today.slice(0, 7)} /></label>
        <button type="submit">ดู</button>
      </form>

      {!overview || !unnamed ? <p className="sr-empty">ดึงยอดขายจาก StoreHub ไม่ได้ในตอนนี้ ลองเปิดใหม่อีกครั้ง</p> : (
        <>
          <section className="sr-sec" id="all">
            <p className="eyebrow">ภาพรวม</p>
            <h3>ยอดรวม {baht(total)} บาท</h3>
            <SalesMethod growthPct={overview.growthPct} store={overview.store} />
            <ul className="sr-rows">
              {people.map((p) => (
                <li key={p.code}>
                  <div>
                    <strong><a href={`#p-${p.code}`}>{p.name}</a></strong>
                    <small>{p.data.shifts} กะ · เป้า {p.data.target === null ? "ยังคิดไม่ได้" : `${baht(p.data.target)} บาท`}{p.data.target ? ` · ทำได้ ${Math.round((p.data.sold / p.data.target) * 100)}%` : ""}</small>
                  </div>
                  <span className="sr-score">{baht(p.data.sold)}</span>
                </li>
              ))}
              <li>
                <div><strong><a href="#p-unnamed">ไม่ระบุคนขาย</a></strong><small>บิลที่ใช้ล็อกอินร้านรวม ยอดไม่เข้าใคร</small></div>
                <span className="sr-score">{baht(unnamed.sold)}</span>
              </li>
            </ul>
          </section>
          {people.map((p) => (
            <section className="sr-sec" id={`p-${p.code}`} key={p.code}>
              <p className="eyebrow">รายคน</p>
              <h3>{p.name}</h3>
              <SalesPersonBlock data={p.data} split={{ period, viewer: p.code, editor: "*", names: Object.fromEntries(names), onShift: roster }} />
              <p className="sr-source">ดูต่อ <Link href={`/admin/staff-record?staff=${encodeURIComponent(p.code)}`}>ผลงานทั้งหมดของ {p.name}</Link></p>
            </section>
          ))}
          <section className="sr-sec" id="p-unnamed">
            <p className="eyebrow">ไม่เข้าใคร</p>
            <h3>ไม่ระบุคนขาย</h3>
            <SalesPersonBlock data={unnamed} unnamed />
          </section>
        </>
      )}
    </main>
  );
}
