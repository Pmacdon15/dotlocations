import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("lethbridge");

export default function LethbridgeLocationsPage() {
  return <RegionLocationsPage slug="lethbridge" />;
}
