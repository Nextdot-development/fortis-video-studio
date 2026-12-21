"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileQuestion } from "lucide-react";
import { EditActions } from "@/components/edit/edit-actions";
import { EditStatus, editMeta } from "@/components/edit/edit-status";
import { EditStrip } from "@/components/edit/edit-strip";
import { EditSummary } from "@/components/edit/edit-summary";
import { EditTabs } from "@/components/edit/edit-tabs";
import { Page } from "@/components/shell/page";
import { StatusBadge } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useEdit } from "@/hooks/use-edit";
import { hospitalShortName } from "@/lib/brand/hospitals";
import { ago } from "@/lib/client/time";
import { useHospitals } from "@/hooks/use-hospitals";

const CRUMBS = [{ label: "Edits", href: "/" }];

/** One edit on its own page (the dashboard shows the same in a side sheet). */
export function EditOverview({ id }: { id: string }) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  const router = useRouter();
  const { edit, missing, error, reload, save, send } = useEdit(id);

  if (missing)
    return (
      <Page crumbs={[...CRUMBS, { label: "Not found" }]} title="Edit not found">
        <Card>
          <EmptyState
            icon={FileQuestion}
            title="This edit no longer exists"
            description="It may have been deleted. Go back to the list to find another edit."
            action={
              <Button asChild>
                <Link href="/">Back to edits</Link>
              </Button>
            }
          />
        </Card>
      </Page>
    );
  if (!edit) return error ? <EditError message={error} onRetry={reload} /> : <EditSkeleton />;

  return (
    <Page
      crumbs={[...CRUMBS, { label: edit.title }]}
      actions={<EditActions edit={edit} onChanged={reload} onDeleted={() => router.push("/")} />}
      title={edit.title}
      description={editMeta(edit, edit.hospital ? hospitalShortName(edit.hospital) : null, ago(edit.updated_at))}
      aside={<StatusBadge status={edit.status} progress={edit.progress} />}
    >
      <EditStatus edit={edit} />
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          <EditSummary edit={edit} />
          <EditStrip edit={edit} />
        </CardContent>
      </Card>
      <EditTabs edit={edit} save={save} send={send} reload={reload} hash />
    </Page>
  );
}

export function EditSkeleton() {
  return (
    <Page crumbs={[...CRUMBS, { label: "Loading…" }]} title={<Skeleton className="h-8 w-72" />}>
      <Skeleton className="h-36 w-full" />
      <Skeleton className="h-9 w-96 max-w-full" />
      <Skeleton className="h-64 w-full" />
    </Page>
  );
}

function EditError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Page crumbs={[...CRUMBS, { label: "Edit" }]} title="Edit">
      <Alert variant="error" title="This edit could not be loaded" action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>
        {message}
      </Alert>
    </Page>
  );
}
