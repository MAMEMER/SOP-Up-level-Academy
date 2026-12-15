import { isCronOrAdmin } from "../../../../lib/cron-auth.ts";
import { isSubmitted } from "../../../../lib/exam-run.ts";
import { fetchPassRules, fetchSet, finishExpired, unfinishedAttempts } from "../../../../lib/exam-run-store.ts";

export const maxDuration = 60;

// A closed tab cannot send the countdown submit. Process saved answers after the network grace.
export async function GET(request: Request) {
  if (!await isCronOrAdmin(request)) return new Response(null, { status: 403 });
  const start = Date.now();
  const due = (await unfinishedAttempts()).filter(a => a.instant && isSubmitted(a, start))
    .sort((a, b) => a.deadlineAt.localeCompare(b.deadlineAt));
  if (due.length) {
    const rules = await fetchPassRules();
    for (const attempt of due) {
      if (Date.now() - start > 27000) break;
      const set = await fetchSet(attempt.setId);
      if (set) await finishExpired(set, attempt, rules);
    }
  }
  return Response.json({ due: due.length });
}
