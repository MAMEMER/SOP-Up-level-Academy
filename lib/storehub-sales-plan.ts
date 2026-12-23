// Pure planning for the StoreHub bill store (sop_storehub_tx_days): which Bangkok days still
// need a StoreHub call. Kept free of I/O so it runs under node --test.

export const DAY_MS = 86400000;
export const BKK_MS = 7 * 3600000;
/** Bump when the stored shape or the fields kept from a bill change: every stored day is refetched. */
export const CACHE_VERSION = 1;
/**
 * How old the stored copy of a day that can still change (today and the two days before) may be
 * before a page asks StoreHub itself. The cron refreshes those days every 10 minutes, so a page
 * only reaches StoreHub when the cron has been silent for this long.
 */
export const FRESH_MS = 45 * 60000;
/** The cron's own limit: on every run it refetches open days older than this. */
export const SYNC_FRESH_MS = 5 * 60000;
/** A day read this long after it ended is treated as closed and never fetched again. */
export const FINAL_AFTER_MS = 48 * 3600000;
/** StoreHub answers reliably for short ranges only. */
export const CHUNK_DAYS = 5;

export type DayMeta = { v?: number; fetchedAt?: number; final?: boolean };

export const bkkDate = (ms: number): string => new Date(ms + BKK_MS).toISOString().slice(0, 10);
export const dayStartMs = (date: string): number => Date.parse(`${date}T00:00:00Z`) - BKK_MS;

/** Bangkok dates that overlap [fromMs, toMs). */
export function datesBetween(fromMs: number, toMs: number): string[] {
  const out: string[] = [];
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return out;
  for (let at = dayStartMs(bkkDate(fromMs)); at < toMs; at += DAY_MS) out.push(bkkDate(at));
  return out;
}

export function isFinalRead(date: string, fetchedAt: number): boolean {
  return fetchedAt >= dayStartMs(date) + DAY_MS + FINAL_AFTER_MS;
}

/** Days to ask StoreHub for: never future days, never closed days, open days only when the stored copy is old. */
export function daysToFetch(dates: string[], stored: Record<string, DayMeta | undefined>, now: number, freshMs = FRESH_MS): string[] {
  const today = bkkDate(now);
  return dates.filter((date) => {
    if (date > today) return false;
    const meta = stored[date];
    if (!meta || meta.v !== CACHE_VERSION || typeof meta.fetchedAt !== "number") return true;
    if (meta.final) return false;
    return now - meta.fetchedAt >= freshMs;
  });
}

/** Groups sorted dates into runs of consecutive days, each at most `max` long. */
export function chunkDays(dates: string[], max = CHUNK_DAYS): string[][] {
  const out: string[][] = [];
  for (const date of [...dates].sort()) {
    const run = out[out.length - 1];
    const last = run?.[run.length - 1];
    if (run && last && run.length < max && dayStartMs(date) - dayStartMs(last) === DAY_MS) run.push(date);
    else out.push([date]);
  }
  return out;
}
