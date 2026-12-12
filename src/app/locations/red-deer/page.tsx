import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("red-deer");

export default function RedDeerLocationsPage() {
  return <RegionLocationsPage slug="red-deer" />;
}
