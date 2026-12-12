import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("edmonton");

export default function EdmontonLocationsPage() {
  return <RegionLocationsPage slug="edmonton" />;
}
