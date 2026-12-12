import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("fort-mcmurray");

export default function FortMcMurrayLocationsPage() {
  return <RegionLocationsPage slug="fort-mcmurray" />;
}
