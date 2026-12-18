/**
 * Sightings that sit on a weigh scale are the scale being open, not a
 * separate spot. Reports made before reports at scales were turned into scale
 * reports, pins moved onto a scale, "still there" taps and social posts
 * placed at a scale can all leave a red sighting on top of the scale's square.
 * This folds them into the scale for display: the sighting is hidden and the
 * scale shows open from the sighting's newest confirmation.
 */

import type { SourceLink } from "@/lib/ingest/sources";
import { emptyPattern, type LatestScaleReport, type ScaleReportSummary } from "@/lib/scale-status";
import { scaleAtSpot } from "@/lib/scales";

export type FoldableSighting = {
  lat: number;
  lng: number;
  lastConfirmedAt: string;
  sourceLink: SourceLink | null;
};

export function foldSightingsIntoScales<S extends FoldableSighting>(
  sightings: readonly S[],
  summaries: readonly ScaleReportSummary[],
): { sightings: S[]; summaries: ScaleReportSummary[] } {
  const adjusted = new Map<string, { lat: number; lng: number }>();
  for (const r of summaries) if (r.position) adjusted.set(r.scaleId, r.position);

  const newest = new Map<string, LatestScaleReport>();
  const kept: S[] = [];
  for (const s of sightings) {
    const scale = scaleAtSpot(s, adjusted);
    if (!scale) {
      kept.push(s);
      continue;
    }
    const prev = newest.get(scale.id);
    if (!prev || new Date(s.lastConfirmedAt).getTime() > new Date(prev.at).getTime()) {
      newest.set(scale.id, {
        status: "open",
        at: s.lastConfirmedAt,
        source: s.sourceLink?.platform ?? "manual",
        sourceLink: s.sourceLink,
      });
    }
  }
  if (newest.size === 0) return { sightings: kept, summaries: [...summaries] };

  const out = summaries.map((r) => {
    const fromSighting = newest.get(r.scaleId);
    if (!fromSighting) return r;
    const latestAt = r.latest ? new Date(r.latest.at).getTime() : Number.NEGATIVE_INFINITY;
    return new Date(fromSighting.at).getTime() > latestAt ? { ...r, latest: fromSighting } : r;
  });
  // Scale reports may have failed to load: the sighting still opens its scale.
  const listed = new Set(summaries.map((r) => r.scaleId));
  for (const [scaleId, latest] of newest) {
    if (!listed.has(scaleId)) out.push({ scaleId, latest, pattern: emptyPattern(), position: null });
  }
  return { sightings: kept, summaries: out };
}
