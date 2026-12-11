import { distanceMeters, isInAlberta } from "@/lib/geo";

/**
 * Limits on "Adjust location". Moves are anonymous like reports, so these keep
 * one person from dragging pins around the province:
 *  - a pin can only move so far (enough to fix a bad geocode, not to relocate it),
 *  - each person gets a handful of moves per hour,
 *  - after someone moves a pin, others can't move it again for a few minutes
 *    (the same person can keep fine-tuning), which stops tug-of-war.
 */
export const MOVE_RULES = {
  maxDistanceM: 50_000,
  minDistanceM: 15,
  perPersonPerHour: 5,
  lockMinutes: 10,
} as const;

export type MoveCheck = {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  /** Moves this person made in the last hour, on any sighting. */
  myRecentMoves: number;
  /** Whether someone else moved this sighting within MOVE_RULES.lockMinutes. */
  movedByOtherRecently: boolean;
};

/** Returns why a move isn't allowed, or null when it's fine. */
export function moveProblem(c: MoveCheck): string | null {
  if (!isInAlberta(c.to.lat, c.to.lng)) return "Pick a spot inside Alberta.";
  const meters = distanceMeters(c.from, c.to);
  if (meters < MOVE_RULES.minDistanceM) return "That's the same spot. Drag the pin to where it really is.";
  if (meters > MOVE_RULES.maxDistanceM) {
    return `That's more than ${MOVE_RULES.maxDistanceM / 1000} km away. If it's a different spot, report a new sighting instead.`;
  }
  if (c.movedByOtherRecently) {
    return "Someone just adjusted this one. Give it a few minutes, then try again if it's still wrong.";
  }
  if (c.myRecentMoves >= MOVE_RULES.perPersonPerHour) {
    return "You've adjusted a lot of locations in the last hour. Try again later.";
  }
  return null;
}

/** A scale can only be adjusted this far from its official coordinates. */
export const SCALE_MAX_FROM_OFFICIAL_M = 3_000;

/** Like moveProblem, plus the scale must stay near its official spot. */
export function scaleMoveProblem(c: MoveCheck & { official: { lat: number; lng: number } }): string | null {
  if (isInAlberta(c.to.lat, c.to.lng) && distanceMeters(c.official, c.to) > SCALE_MAX_FROM_OFFICIAL_M) {
    return `Scales can only be adjusted within ${SCALE_MAX_FROM_OFFICIAL_M / 1000} km of the official location.`;
  }
  return moveProblem(c);
}
