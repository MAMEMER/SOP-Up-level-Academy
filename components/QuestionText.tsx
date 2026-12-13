import { splitEssay } from "../lib/exam-bank.ts";

/** Question text; essay prompts with numbered sub-questions show as scenario + list. */
export function QuestionText({ text, type, className }: { text: string; type: string; className?: string }) {
  const parts = type === "essay" ? splitEssay(text) : null;
  if (!parts) return <p className={className}>{text}</p>;
  return (
    <div className={`qtext ${className || ""}`}>
      {parts.scenario ? <p className="qtext__scene">{parts.scenario}</p> : null}
      {parts.lead ? <p className="qtext__lead">{parts.lead}</p> : null}
      <ol className="qtext__points">
        {parts.points.map((p, i) => <li key={i}>{p}</li>)}
      </ol>
    </div>
  );
}
