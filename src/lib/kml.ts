import { sightingState, timeAgo } from "@/lib/lifecycle";
import { currentScaleStatus, type ScaleReportSummary } from "@/lib/scale-status";
import { SCALE_KIND_LABELS, SCALES, scaleTitle } from "@/lib/scales";

type KmlSighting = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  lastConfirmedAt: string;
  confirmationCount: number;
  notThereVotes?: number;
};

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Every fixed scale, with its open/closed status when a report is under 3 hours old. */
function scalePlacemarks(reports: ScaleReportSummary[], now: number): string {
  const byId = new Map(reports.map((r) => [r.scaleId, r]));
  return SCALES.map((scale) => {
    const report = byId.get(scale.id)?.latest ?? null;
    const at = byId.get(scale.id)?.position ?? scale;
    const status = currentScaleStatus(report, now);
    const statusText =
      status === "unknown" || !report
        ? "No recent reports"
        : `${status === "open" ? "Open" : "Closed"}, reported ${timeAgo(report.at, now)}`;
    return `      <Placemark>
        <name>${escapeXml(`${scaleTitle(scale)}${status === "unknown" ? "" : ` (${status})`}`)}</name>
        <description>${escapeXml(`${SCALE_KIND_LABELS[scale.kind]} · ${scale.name} · ${statusText}`)}</description>
        <styleUrl>#scale_${status}</styleUrl>
        <Point><coordinates>${at.lng},${at.lat},0</coordinates></Point>
      </Placemark>`;
  }).join("\n");
}

export function buildKml(sightings: KmlSighting[], now: number, scaleReports: ScaleReportSummary[] = []): string {
  const placemarks = sightings
    .map((s) => ({ ...s, state: sightingState(s.lastConfirmedAt, now, s.notThereVotes) }))
    .filter((s) => s.state !== "gone")
    .map((s) => {
      const title = `${s.state === "unconfirmed" ? "(unconfirmed) " : ""}${
        s.label || s.road || "DOT sighting"
      }${s.direction ? ` ${s.direction}` : ""}`;
      const detail = `Last confirmed ${timeAgo(s.lastConfirmedAt, now)} · ${s.confirmationCount} report(s)${
        s.notThereVotes ? ` · ${s.notThereVotes} said not there` : ""
      }`;
      return `    <Placemark>
      <name>${escapeXml(title)}</name>
      <description>${escapeXml(detail)}</description>
      <styleUrl>#${s.state}</styleUrl>
      <Point><coordinates>${s.lng},${s.lat},0</coordinates></Point>
    </Placemark>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Alberta DOT Locations</name>
    <Style id="active"><IconStyle><color>ff2626dc</color></IconStyle></Style>
    <Style id="unconfirmed"><IconStyle><color>e6695547</color></IconStyle></Style>
    <Style id="scale_open"><IconStyle><color>ff5eb910</color></IconStyle></Style>
    <Style id="scale_closed"><IconStyle><color>ff554133</color></IconStyle></Style>
    <Style id="scale_unknown"><IconStyle><color>ffffffff</color></IconStyle></Style>
${placemarks}
    <Folder>
      <name>Weigh scales</name>
${scalePlacemarks(scaleReports, now)}
    </Folder>
  </Document>
</kml>
`;
}
