import { Suspense } from "react";
import { EditStats } from "@/components/edits/edit-stats";
import { EditsDashboard } from "@/components/edits/edits-dashboard";
import { NewEditMenu } from "@/components/edits/new-edit-menu";
import { Page } from "@/components/shell/page";

export default function DashboardPage() {
  return (
    <Page
      crumbs={[{ label: "Edits" }]}
      actions={<NewEditMenu />}
      title="Edits"
    >
      <Suspense fallback={<EditStats edits={null} />}>
        <EditsDashboard />
      </Suspense>
    </Page>
  );
}
