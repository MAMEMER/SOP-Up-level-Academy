"use client";

// ปุ่ม "แจ้งบัค" ของหน้า /gym-online-test — ใช้ทางเดียวกับ BugReportFab (เขียน Firestore
// `tickets`, รูปบีบเป็น data URL แนบในเอกสาร) แต่ติดป้าย source:'gym-online' + path ของหน้า
// เพื่อให้แยกบัคจากการลอง Gym Online ออกจากบัคของเว็บ SOP ได้.

import { useRef, useState } from "react";
import { Bug, CircleCheck, X } from "lucide-react";
import { compressImage, MAX_FILES } from "./BugReportFab.tsx";

type Status = "idle" | "submitting" | "sent";
type Shot = { id: string; dataUrl: string };

export const GYM_ONLINE_TICKET_SOURCE = "gym-online";
export const GYM_ONLINE_PAGE_PATH = "/gym-online-test";

export function GymOnlineBugReport({
  reporterEmail,
  reporterName,
  label = "แจ้งบัค",
  className = "primary-action gym-bug-btn"
}: {
  reporterEmail: string;
  reporterName: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function close() {
    setOpen(false);
    setTimeout(() => { setDescription(""); setShots([]); setStatus("idle"); setError(""); }, 250);
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    let picked = Array.from(list);
    const room = MAX_FILES - shots.length;
    if (picked.length > room) {
      setError(`แนบรูปได้สูงสุด ${MAX_FILES} รูป`);
      picked = picked.slice(0, room);
    } else { setError(""); }
    for (const file of picked) {
      const dataUrl = await compressImage(file);
      if (!dataUrl) { setError("มีรูปที่ใหญ่หรือเปิดไม่ได้ ลองรูปอื่น"); continue; }
      setShots((prev) => (prev.length >= MAX_FILES ? prev : [...prev, { id: `${Date.now()}_${Math.round(Math.random() * 1e6)}`, dataUrl }]));
    }
  }

  async function send() {
    setError("");
    const text = description.trim();
    if (!text && shots.length === 0) { setError("พิมพ์รายละเอียด หรือแนบรูปสักอย่าง"); return; }
    const firstLine = (text.split("\n")[0] || "แจ้งบัคจากการลอง Gym Online").trim();
    setStatus("submitting");
    try {
      const [{ addDoc, collection, serverTimestamp }, { db }] = await Promise.all([
        import("firebase/firestore"),
        import("../lib/firebase-client.ts")
      ]);
      const base = {
        type: "bug",
        description: text.slice(0, 4000),
        attachments: shots.map((s) => s.dataUrl),
        attachmentCount: shots.length,
        url: typeof window !== "undefined" ? window.location.href : "",
        path: GYM_ONLINE_PAGE_PATH,
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        status: "open",
        notified: false,
        userId: null,
        email: reporterEmail,
        displayName: reporterName,
        createdAt: serverTimestamp(),
        createdAtMs: Date.now()
      };
      try {
        await addDoc(collection(db, "tickets"), { ...base, title: firstLine.slice(0, 200), source: GYM_ONLINE_TICKET_SOURCE });
      } catch (e) {
        // ถ้ากฎ Firestore ไม่รับ source ใหม่ ส่งแบบเดียวกับปุ่มแจ้งบัคปกติ แล้วติดป้ายในหัวข้อแทน
        if ((e as { code?: string })?.code !== "permission-denied") throw e;
        await addDoc(collection(db, "tickets"), { ...base, title: `[gym-online] ${firstLine}`.slice(0, 200), source: "sop" });
      }
      setStatus("sent");
      setTimeout(close, 1800);
    } catch (e) {
      setError("ส่งไม่สำเร็จ: " + ((e as Error)?.message || "ลองใหม่อีกครั้ง"));
      setStatus("idle");
    }
  }

  const busy = status === "submitting";

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Bug size={18} aria-hidden="true" /> {label}
      </button>
      {open && (
        <div className="fab-overlay" onClick={close}>
          <div className="fab-modal gym-bug-modal" role="dialog" aria-modal="true" aria-label="แจ้งบัค Gym Online" onClick={(e) => e.stopPropagation()}>
            <div className="fab-modal-head">
              <strong>แจ้งบัค Gym Online</strong>
              <button type="button" className="gym-bug-x" aria-label="ปิด" onClick={close}><X size={18} aria-hidden="true" /></button>
            </div>
            <p className="fab-sub">บอกให้ครบ 3 อย่าง ทีมจะแก้ได้เร็วที่สุด</p>
            {status === "sent" ? (
              <div className="fab-sent"><CircleCheck className="ui-inline-icon" size={16} aria-hidden="true" /> ส่งแล้ว ขอบคุณ ทีมจะรีบดูให้</div>
            ) : (
              <div className="fab-body">
                <label className="gym-bug-label">เกิดอะไรขึ้น
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={4000}
                    rows={5}
                    placeholder={"อยู่ขั้นไหน (เช่น ขั้นที่ 7 โต๊ะ 2)\nกดอะไรไป\nเห็นอะไร หรือควรเป็นยังไง"}
                  />
                </label>
                <div className="gym-bug-label">แนบรูปหน้าจอ (ไม่บังคับ · สูงสุด {MAX_FILES})
                  <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                  <div className="fab-shots">
                    {shots.map((s) => (
                      <div key={s.id} className="fab-shot">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s.dataUrl} alt="รูปที่แนบ" />
                        <button type="button" className="fab-shot-x" aria-label="ลบรูป" onClick={() => setShots((prev) => prev.filter((x) => x.id !== s.id))}>
                          <X size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {shots.length < MAX_FILES && (
                      <button type="button" className="fab-shot-add" aria-label="เพิ่มรูป" onClick={() => fileRef.current?.click()}>
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                          <line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
                {error && <p className="fab-err">{error}</p>}
                <button type="button" className="fab-send btn-cute" onClick={send} disabled={busy || (!description.trim() && shots.length === 0)}>
                  {busy ? "กำลังส่ง…" : "ส่ง"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
