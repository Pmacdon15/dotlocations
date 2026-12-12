import { RegionLocationsPage } from "@/components/region-locations-page";
import { buildRegionMetadata } from "@/lib/regions";

export const ensureStatic = "shell";
export const metadata = buildRegionMetadata("medicine-hat");

export default function MedicineHatLocationsPage() {
  return <RegionLocationsPage slug="medicine-hat" />;
}
