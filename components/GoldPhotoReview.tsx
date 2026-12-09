"use client";

import { useMemo, useState } from "react";
import { Camera, Check, ImageIcon, Images, MessageCircle, Clock, XCircle } from "lucide-react";
import { thaiDateTime, type ReviewRow } from "../lib/gold-photo-review.ts";
import type { TargetStatus } from "../lib/work-targets.ts";

type Filter = "all" | TargetStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "got", label: "ได้รูปแล้ว" },
  { key: "contacted", label: "ทักแล้ว รอตอบ" },
  { key: "declined", label: "ไม่สะดวก" },
  { key: "todo", label: "ยังไม่ทัก" }
];

type Summary = { total: number; got: number; contacted: number; declined: number; todo: number };

export function GoldPhotoReview({ rows, summary, title }: { rows: ReviewRow[]; summary: Summary; title: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<"list" | "gallery">("list");
  const shown = useMemo(() => rows.filter((r) => filter === "all" || r.status === filter), [rows, filter]);
  const gallery = useMemo(() => rows.filter((r) => r.images.length > 0), [rows]);
  const pct = (n: number) => (summary.total ? (n / summary.total) * 100 : 0);

  return (
    <section className="tg gpr" aria-label="ตรวจงานลูกค้า Gold+">
      <header className="tg__head">
        <strong>{title}</strong>
        <span className="tg__sum">
          ได้รูปแล้ว <b>{summary.got}</b>/{summary.total} คน
        </span>
      </header>

      <div className="gpr__stats">
        <div className="gpr__stat is-got">
          <Images size={18} aria-hidden />
          <b>{summary.got}</b>
          <span>ได้รูปแล้ว</span>
        </div>
        <div className="gpr__stat is-contacted">
          <MessageCircle size={18} aria-hidden />
          <b>{summary.contacted}</b>
          <span>ทักแล้ว รอตอบ</span>
        </div>
        <div className="gpr__stat is-declined">
          <XCircle size={18} aria-hidden />
          <b>{summary.declined}</b>
          <span>ไม่สะดวก</span>
        </div>
        <div className="gpr__stat">
          <Clock size={18} aria-hidden />
          <b>{summary.todo}</b>
          <span>ยังไม่ทัก</span>
        </div>
      </div>

      <div className="tg__bar" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.got}>
        <span className="tg__bar-got" style={{ width: pct(summary.got) + "%" }} />
        <span className="tg__bar-contacted" style={{ width: pct(summary.contacted + summary.declined) + "%" }} />
      </div>

      <div className="tg__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "is-on" : ""} onClick={() => setView("list")}>
          รายชื่อ
        </button>
        <button type="button" role="tab" aria-selected={view === "gallery"} className={view === "gallery" ? "is-on" : ""} onClick={() => setView("gallery")}>
          <ImageIcon size={15} aria-hidden /> รูปที่ได้ ({gallery.length})
        </button>
      </div>

      {view === "gallery" ? (
        gallery.length ? (
          <div className="tg__gallery">
            {gallery.map((r) => (
              <figure key={r.index}>
                <a href={r.images[0]} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.images[0]} alt={r.name} loading="lazy" />
                </a>
                <figcaption>
                  <b>{r.name}</b>
                  {r.rank ? <span>{r.rank}</span> : null}
                  {r.admin ? <span>{r.admin} · {thaiDateTime(r.at)}</span> : null}
                  {r.images.length > 1 ? <span>+{r.images.length - 1} รูป</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p className="tg__muted">ยังไม่มีรูป</p>
        )
      ) : (
        <>
          <div className="tg__filters">
            {FILTERS.map((f) => {
              const n = f.key === "all" ? summary.total : summary[f.key];
              return (
                <button key={f.key} type="button" className={filter === f.key ? "is-on" : ""} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label} {n}
                </button>
              );
            })}
          </div>
          <ul className="tg__list gpr__list">
            {shown.map((r) => (
              <li key={r.index} className={"tg-row is-" + r.status}>
                <div className="tg-row__main gpr__row">
                  {r.images[0] ? (
                    <a href={r.images[0]} target="_blank" rel="noreferrer" aria-label={"เปิดรูปของ " + r.name}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img className="tg-row__thumb" src={r.images[0]} alt="" loading="lazy" />
                    </a>
                  ) : (
                    <span className="tg-row__thumb is-empty" aria-hidden>
                      <Camera size={16} />
                    </span>
                  )}
                  <span className="tg-row__name">
                    <b>{r.name}</b>
                    <span>
                      {[r.rank, r.admin ? "บันทึกโดย " + r.admin : "", r.admin ? thaiDateTime(r.at) : ""].filter(Boolean).join(" · ")}
                    </span>
                    {r.note ? <span>โน้ต: {r.note}</span> : null}
                  </span>
                  <span className={"tg-chip is-" + r.status}>
                    {r.status === "got" ? <Check size={13} aria-hidden /> : null}
                    {r.statusLabel}
                  </span>
                </div>
                {r.images.length > 1 ? (
                  <div className="gpr__more">
                    {r.images.slice(1).map((u, i) => (
                      <a key={i} href={u} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt="" loading="lazy" />
                      </a>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
            {!shown.length ? <li className="tg__muted">ไม่มีชื่อในสถานะนี้</li> : null}
          </ul>
        </>
      )}
    </section>
  );
}
