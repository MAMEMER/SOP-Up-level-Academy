"use client";

import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import type { FileImportResult } from "../lib/exam-file-import.ts";

const MAX_BYTES = 5 * 1024 * 1024;

/** Gzip in the browser so a 5 MB file fits the server-action body limit. Falls back to plain text. */
async function pack(file: File): Promise<FormData> {
  const form = new FormData();
  if (typeof CompressionStream === "function") {
    const gz = await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    form.set("file", gz, "import.json.gz");
    form.set("gzip", "1");
  } else {
    form.set("file", file, "import.json");
  }
  return form;
}

export function ExamFileImport({ run }: { run: (form: FormData) => Promise<FileImportResult> }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<FileImportResult>();
  const [busy, setBusy] = useState(false);

  async function submit(token?: string) {
    if (!file) return;
    setBusy(true);
    try {
      const form = await pack(file);
      if (token) form.set("token", token);
      setResult(await run(form));
    } catch {
      setResult({ error: "เชื่อมต่อไม่ได้ กรุณาตรวจยอดอีกครั้ง" });
    } finally {
      setBusy(false);
    }
  }

  function pick(f: File | null) {
    setResult(undefined);
    if (f && f.size > MAX_BYTES) {
      setFile(null);
      setResult({ error: "ไฟล์ใหญ่เกิน 5 MB" });
      if (input.current) input.current.value = "";
      return;
    }
    setFile(f);
  }

  function reset() {
    setFile(null);
    setResult(undefined);
    if (input.current) input.current.value = "";
  }

  const preview = result && "summary" in result ? result : null;
  const s = preview?.summary;
  const button = "staff-eval__btn";
  return <section aria-label="นำเข้าไฟล์ข้อสอบ" className="exam-file-import">
    <b>นำเข้าไฟล์ข้อสอบ (JSON)</b>
    <p className="staff-eval__muted">ไฟล์ที่ตรวจแล้ว ไม่เกิน 5 MB · กดตรวจยอดก่อน ยังไม่มีการบันทึก · นำเข้าไฟล์เดิมซ้ำจะไม่เขียนทับ (ดูจาก importVersion ในไฟล์)</p>
    <div className="exam-file-import__row">
      <label className={button + " exam-file-import__pick"}>
        <FileUp size={17} aria-hidden /> {file ? "เปลี่ยนไฟล์" : "เลือกไฟล์"}
        <input ref={input} type="file" accept=".json,application/json" disabled={busy}
          onChange={e => pick(e.target.files?.[0] ?? null)} />
      </label>
      {file && <span className="exam-file-import__name">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>}
      {file && !preview && <button className={button + " staff-eval__btn--primary"} disabled={busy} onClick={() => submit()}>ตรวจยอดก่อนนำเข้า</button>}
    </div>
    <div role="status" className="exam-file-import__status">
      {busy ? "กำลังดำเนินการ…" : result && "error" in result ? result.error :
        s && preview ? <>
          <strong>{preview.token ? "ตรวจยอดแล้ว ยังไม่บันทึก · จะนำเข้า" : "นำเข้าแล้ว"} {s.total} ข้อ</strong>
          <div>ไฟล์ {s.version}{s.note ? ` · ${s.note}` : ""}</div>
          <div>แก้ข้อเดิม {s.updated} · เพิ่มข้อใหม่ {s.created} · กองช้อยส์ {s.pools}</div>
          <div>นำเข้าไฟล์นี้ไปแล้ว {s.already} · ไม่พบรหัส {s.unknown.length} · ข้อมูลไม่ผ่าน {s.invalid.length}</div>
          {!!s.unknown.length && <div>ไม่พบ: {s.unknown.join(", ")}</div>}
          {!!s.invalid.length && <details>
            <summary>ข้อที่ข้าม ({s.invalid.length})</summary>
            <ul>{s.invalid.map((x, i) => <li key={i}>{x.ref}: {x.reason}</li>)}</ul>
          </details>}
        </> : null}
    </div>
    {!busy && preview && (preview.token === null
      ? <div className="exam-file-import__row">
        <button className={button} onClick={() => location.reload()}>โหลดคลังล่าสุด</button>
      </div>
      : <div className="exam-file-import__row">
        {preview.summary.total > 0 && <button className={button + " staff-eval__btn--primary"}
          onClick={() => submit(preview.token!)}>ยืนยันนำเข้า {preview.summary.total} ข้อ</button>}
        <button className={button} onClick={reset}>ยกเลิก</button>
      </div>)}
  </section>;
}
