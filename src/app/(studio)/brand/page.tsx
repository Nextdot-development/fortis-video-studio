import { BrandOverview } from "@/components/brand/brand-overview";
import { Page } from "@/components/shell/page";

export default function BrandPage() {
  return (
    <Page
      crumbs={[{ label: "Brand" }]}
      title="Brand"
    >
      <BrandOverview />
    </Page>
  );
}
