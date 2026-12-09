"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Camera, Check, ImageIcon, Search, X } from "lucide-react";
import { EvidencePhotosInput } from "./EvidencePhotosInput.tsx";
import { displayNameFor } from "../lib/employee-directory.ts";
import { fetchTargetRecords, saveTargetRecord } from "../lib/work-projects-store.ts";
import type { WorkProject } from "../lib/work-projects.ts";
import {
  TARGET_STATUS_LABEL,
  effectiveStatus,
  matchesQuery,
  summarizeTargets,
  type TargetRecord,
  type TargetStatus,
  type WorkTarget
} from "../lib/work-targets.ts";

// แหล่งรวมรายชื่อ + รูปของงานที่ทีมช่วยกันไล่ทำ: ทุกคนในงานเห็นตรงกันว่าใครทักแล้ว ใครได้รูปแล้ว
// แตะชื่อ → เปลี่ยนสถานะ / แนบรูป · แท็บ "รูปที่ได้" = แกลเลอรีรวมรูปทั้งหมด

type Filter = "all" | TargetStatus;
const FILTERS: Filter[] = ["all", "todo", "contacted", "got", "declined"];
const PICKABLE: TargetStatus[] = ["todo", "contacted", "declined"];

function thaiTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  } catch {
    return iso;
  }
}

export function WorkTargetBoard({ project, readOnly = false }: { project: WorkProject; readOnly?: boolean }) {
  const targets = useMemo(() => project.targets || [], [project.targets]);
  const [records, setRecords] = useState<Record<string, TargetRecord>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "gallery">("list");
  const [openKey, setOpenKey] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await fetchTargetRecords(project.id);
      setRecords(Object.fromEntries(list.map((r) => [r.key, r])));
      setError(null);
    } catch {
      setError("โหลดรายชื่อไม่สำเร็จ ลองรีเฟรชหน้า");
    } finally {
      setLoaded(true);
    }
  }, [project.id]);

  useEffect(() => {
    void reload();
    // คนอื่นในทีมอาจบันทึกอยู่พร้อมกัน — ดึงใหม่ทุก 30 วิ ตอนเปิดหน้านี้ค้างไว้
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  if (!targets.length) return null;
  const summary = summarizeTargets(targets, records);
  const shown = targets.filter((t) => matchesQuery(t, query) && (filter === "all" || effectiveStatus(records[t.key]) === filter));
  const gallery = targets.filter((t) => (records[t.key]?.images.length || 0) > 0);

  return (
    <section className="tg" aria-label="รายชื่อและรูปลูกค้า">
      <header className="tg__head">
        <strong>รายชื่อ + รูป ({summary.total} คน)</strong>
        <span className="tg__sum">
          ได้รูปแล้ว <b>{summary.counts.got}</b> · ทักแล้ว {summary.reached}/{summary.total}
        </span>
      </header>
      <div className="tg__bar" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.counts.got}>
        <span className="tg__bar-got" style={{ width: `${(summary.counts.got / summary.total) * 100}%` }} />
        <span className="tg__bar-contacted" style={{ width: `${((summary.counts.contacted + summary.counts.declined) / summary.total) * 100}%` }} />
      </div>

      <div className="tg__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "is-on" : ""} onClick={() => setView("list")}>
          รายชื่อ
        </button>
        <button type="button" role="tab" aria-selected={view === "gallery"} className={view === "gallery" ? "is-on" : ""} onClick={() => setView("gallery")}>
          <ImageIcon size={15} aria-hidden /> รูปที่ได้ ({gallery.length})
        </button>
      </div>

      {error ? <p className="tg__error">{error}</p> : null}
      {!loaded ? <p className="tg__muted">กำลังโหลด…</p> : null}

      {loaded && view === "gallery" ? (
        gallery.length ? (
          <div className="tg__gallery">
            {gallery.map((t) => (
              <figure key={t.key}>
                <a href={records[t.key].images[0]} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={records[t.key].images[0]} alt={t.label} loading="lazy" />
                </a>
                <figcaption>
                  <b>{t.label}</b>
                  {t.sub ? <span>{t.sub}</span> : null}
                  {records[t.key].images.length > 1 ? <span>+{records[t.key].images.length - 1} รูป</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p className="tg__muted">ยังไม่มีรูป</p>
        )
      ) : null}

      {loaded && view === "list" ? (
        <>
          <div className="tg__filters">
            {FILTERS.map((f) => {
              const n = f === "all" ? summary.total : summary.counts[f];
              return (
                <button key={f} type="button" className={filter === f ? "is-on" : ""} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === "all" ? "ทั้งหมด" : TARGET_STATUS_LABEL[f]} {n}
                </button>
              );
            })}
          </div>
          <label className="tg__search">
            <Search size={16} aria-hidden />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นชื่อ / แรงค์ / เบอร์" inputMode="search" />
            {query ? (
              <button type="button" aria-label="ล้างคำค้น" onClick={() => setQuery("")}>
                <X size={16} aria-hidden />
              </button>
            ) : null}
          </label>
          <ul className="tg__list">
            {shown.map((t) => (
              <TargetRow
                key={t.key}
                project={project}
                target={t}
                record={records[t.key]}
                open={openKey === t.key}
                readOnly={readOnly}
                onToggle={() => setOpenKey(openKey === t.key ? null : t.key)}
                onSaved={(r) => setRecords((prev) => ({ ...prev, [r.key]: r }))}
              />
            ))}
            {!shown.length ? <li className="tg__muted">ไม่มีชื่อตรงกับที่เลือก</li> : null}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function TargetRow({
  project,
  target,
  record,
  open,
  readOnly,
  onToggle,
  onSaved
}: {
  project: WorkProject;
  target: WorkTarget;
  record: TargetRecord | undefined;
  open: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onSaved: (record: TargetRecord) => void;
}) {
  const status = effectiveStatus(record);
  const [photos, setPhotos] = useState((record?.images || []).join("\n"));
  const [note, setNote] = useState(record?.note || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPhotos((record?.images || []).join("\n"));
      setNote(record?.note || "");
    }
  }, [open, record]);

  async function save(next: TargetStatus) {
    setSaving(true);
    setError(null);
    const images = photos.split("\n").map((u) => u.trim()).filter(Boolean);
    try {
      await saveTargetRecord({ id: project.id, key: target.key, status: next, images, note });
      onSaved({
        projectId: project.id,
        key: target.key,
        status: images.length ? "got" : next,
        images,
        note,
        by: "",
        at: new Date().toISOString()
      });
      if (images.length || next !== "todo") onToggle();
    } catch (e) {
      setError(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className={`tg-row is-${status}`}>
      <button type="button" className="tg-row__main" aria-expanded={open} onClick={onToggle}>
        {record?.images[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="tg-row__thumb" src={record.images[0]} alt="" loading="lazy" />
        ) : (
          <span className="tg-row__thumb is-empty" aria-hidden>
            <Camera size={16} />
          </span>
        )}
        <span className="tg-row__name">
          <b>{target.label}</b>
          <span>{[target.sub, target.phone].filter(Boolean).join(" · ")}</span>
        </span>
        <span className={`tg-chip is-${status}`}>
          {status === "got" ? <Check size={13} aria-hidden /> : null}
          {TARGET_STATUS_LABEL[status]}
        </span>
      </button>
      {record && record.by ? (
        <p className="tg-row__by">
          {displayNameFor(record.by)} · {thaiTime(record.at)}
          {record.note ? ` · ${record.note}` : ""}
        </p>
      ) : null}
      {open && !readOnly ? (
        <div className="tg-row__edit">
          <EvidencePhotosInput value={photos} onChange={setPhotos} max={3} label="รูปลูกค้า (ที่ลูกค้าบอกว่าลงเพจได้)" disabled={saving} />
          <input className="tg-row__note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="โน้ต เช่น ทักทาง LINE / มาร้านวันเสาร์" maxLength={300} />
          <div className="tg-row__actions">
            {photos.trim() ? (
              <button type="button" className="btn-cute" disabled={saving} onClick={() => save("got")}>
                บันทึก · ได้รูปแล้ว
              </button>
            ) : (
              PICKABLE.map((s) => (
                <button key={s} type="button" className={s === "contacted" ? "btn-cute" : "btn-soft"} disabled={saving} onClick={() => save(s)}>
                  {TARGET_STATUS_LABEL[s]}
                </button>
              ))
            )}
          </div>
          {error ? <p className="tg__error">{error}</p> : null}
        </div>
      ) : null}
    </li>
  );
}
