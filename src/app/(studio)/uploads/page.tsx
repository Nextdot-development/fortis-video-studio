import { Page } from "@/components/shell/page";
import { UploadsOverview } from "@/components/uploads/uploads-overview";

export default function UploadsPage() {
  return (
    <Page crumbs={[{ label: "Uploads" }]} title="Uploads">
      <UploadsOverview />
    </Page>
  );
}
