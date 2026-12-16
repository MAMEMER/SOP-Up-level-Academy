import { gameTag, splitEssay } from "../lib/exam-bank.ts";

/** Small "Pokémon TCG / Disney Lorcana / Riftbound" label shown before a question. Nothing for general/untagged. */
export function GameTag({ game }: { game?: unknown }) {
  const label = gameTag(game);
  return label ? <span className="exam-game" data-game={String(game)}>{label}</span> : null;
}

/** Question text; essay prompts with numbered sub-questions show as scenario + list. */
export function QuestionText({ text, type, className, game }: { text: string; type: string; className?: string; game?: unknown }) {
  const parts = type === "essay" ? splitEssay(text) : null;
  if (!parts) return <p className={className}><GameTag game={game} />{text}</p>;
  return (
    <div className={`qtext ${className || ""}`}>
      {parts.scenario ? <p className="qtext__scene"><GameTag game={game} />{parts.scenario}</p> : <GameTag game={game} />}
      {parts.lead ? <p className="qtext__lead">{parts.lead}</p> : null}
      <ol className="qtext__points">
        {parts.points.map((p, i) => <li key={i}>{p}</li>)}
      </ol>
    </div>
  );
}
