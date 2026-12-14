import type { ExamResult } from "../lib/exam-run.ts";

function status(passed: boolean | null) {
  if (passed === null) return "รอตรวจข้อเขียน";
  return <span className={`staff-eval__st staff-eval__st--${passed ? "ok" : "low"}`}>{passed ? "ผ่าน" : "ไม่ผ่าน"}</span>;
}

export function ExamResultTable({ result }: { result: ExamResult }) {
  return (
    <div className="exam-take__scores">
      <b>ผลรวม {status(result.passed)}</b>
      <p className="staff-eval__muted">ต้องได้รวมอย่างน้อย {result.minPercent}% และผ่านทุกหมวดบังคับ</p>
      <table aria-label="คะแนนรายหมวด">
        <thead><tr><th>หมวด</th><th>คะแนน</th><th>%</th><th>ผล</th></tr></thead>
        <tbody>
          {result.categories.map(row => (
            <tr key={row.cat}>
              <th scope="row">{row.cat}<small>ขั้นต่ำ {row.minPercent}%{row.critical ? " · บังคับ" : ""}</small></th>
              {row.passed === null ? <td colSpan={3}>{status(null)}</td> : (
                <>
                  <td>{row.mcRight + row.essayPoints}/{row.mcTotal + row.essayMax}</td>
                  <td>{row.percent}%</td>
                  <td>{status(row.passed)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
