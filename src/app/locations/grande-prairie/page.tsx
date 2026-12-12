import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("grande-prairie");

export default function GrandePrairieLocationsPage() {
  return <RegionLocationsPage slug="grande-prairie" />;
}
