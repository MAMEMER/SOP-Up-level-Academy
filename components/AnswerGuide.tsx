import { GUIDE_HINT, GUIDE_LEAD, headingPoints } from "../lib/exam-guide.ts";

/** "ตอบให้ครอบคลุม:" + the guide headings under a written question. Nothing when there is no guide. */
export function AnswerGuide({ guide, hint = true }: { guide?: string[]; hint?: boolean }) {
  if (!guide?.length) return null;
  return (
    <div className="answer-guide">
      <p className="answer-guide__lead">{GUIDE_LEAD}</p>
      <ul className="answer-guide__list">
        {guide.map((h, i) => {
          const points = headingPoints(h);
          const title = points === null ? h : h.replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:คะแนน)?\s*\)\s*$/, "");
          return (
            <li key={i}>
              <span>{title}</span>
              {points !== null ? <small className="answer-guide__pts">{points} คะแนน</small> : null}
            </li>
          );
        })}
      </ul>
      {hint ? <p className="answer-guide__hint">{GUIDE_HINT}</p> : null}
    </div>
  );
}
