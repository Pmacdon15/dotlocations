import { sightingState, timeAgo } from "@/lib/lifecycle";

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

export function buildKml(sightings: KmlSighting[], now: number): string {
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
    <Style id="unconfirmed"><IconStyle><color>80b8a394</color></IconStyle></Style>
${placemarks}
  </Document>
</kml>
`;
}
