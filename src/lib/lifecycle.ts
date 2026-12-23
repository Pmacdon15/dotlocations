/**
 * Sighting lifecycle, driven by `last_confirmed_at`:
 *   0–4 h   → active       (shown normally)
 *   4–12 h  → unconfirmed  (greyed out: nobody has re-reported it)
 *   12 h +  → gone         (removed from the map)
 * A new report or confirmation of the same spot resets the clock.
 *
 * "Not there" flips it the other way: a "Not there" vote made since the last
 * confirmation greys the pin out right away. A new report or "Still there"
 * restarts the clock, which clears the votes and turns it red again, so the
 * pin follows whatever people said most recently.
 */
export const ACTIVE_FOR_MS = 4 * 60 * 60 * 1000;
export const VISIBLE_FOR_MS = 12 * 60 * 60 * 1000;

/** No post is read this long after it was posted (see `isTooOldToRead`): a day, or 25 h when clocks go back. */
export const LATE_POST_MAX_MS = 25 * 60 * 60 * 1000;

const albertaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", dateStyle: "short" });

/**
 * Whether a social post is too old to use. Posts from the last 12 hours go on
 * the map. Older ones from the same Alberta day are still recorded, so one that
 * earlier polls missed shows up in History.
 */
export function isTooOldToRead(postedAt: Date, now: number = Date.now()): boolean {
  if (now - postedAt.getTime() < VISIBLE_FOR_MS) return false;
  return albertaDay.format(postedAt) !== albertaDay.format(now);
}

export type SightingState = "active" | "unconfirmed" | "gone";

export function sightingState(
  lastConfirmedAt: string | Date,
  now: number = Date.now(),
  notThereVotes = 0,
): SightingState {
  const age = now - new Date(lastConfirmedAt).getTime();
  if (age < ACTIVE_FOR_MS && notThereVotes === 0) return "active";
  if (age < VISIBLE_FOR_MS) return "unconfirmed";
  return "gone";
}

export function timeAgo(date: string | Date, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(date).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min ago` : `${hours} h ago`;
}

export function notThereText(votes: number): string {
  return `${votes} ${votes === 1 ? "person says" : "people say"} it's gone`;
}
