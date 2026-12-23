"use client";

import Link from "next/link";
import { FileQuestion, Maximize2 } from "lucide-react";
import { EditActions } from "@/components/edit/edit-actions";
import { EditStatus, editMeta } from "@/components/edit/edit-status";
import { EditStrip } from "@/components/edit/edit-strip";
import { EditSummary } from "@/components/edit/edit-summary";
import { EditTabs } from "@/components/edit/edit-tabs";
import { StatusBadge } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useEdit } from "@/hooks/use-edit";
import { hospitalShortName } from "@/lib/brand/hospitals";
import { ago } from "@/lib/client/time";
import { useHospitals } from "@/hooks/use-hospitals";

type Props = { id: string; onClose: () => void; onChanged: () => void };

/** One edit in a side sheet over the dashboard. */
export function EditSheet({ id, onClose, onChanged }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  const { edit, missing, error, reload, save, send } = useEdit(id);
  const changed = async () => {
    await reload();
    onChanged();
  };

  return (
    <Sheet
      onClose={onClose}
      label={edit?.title ?? "Edit"}
      header={
        edit ? (
          <>
            <h2 className="truncate text-15 leading-7 font-semibold">{edit.title}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={edit.status} progress={edit.progress} />
              <Link href={`/edits/${edit.id}`} className="inline-flex items-center gap-1 text-13 text-muted-foreground transition-colors duration-150 hover:text-foreground">
                <Maximize2 className="size-3.5" /> Full screen with preview
              </Link>
            </div>
            <p className="mt-2 text-13 text-muted-foreground">{editMeta(edit, edit.hospital ? hospitalShortName(edit.hospital) : null, ago(edit.updated_at))}</p>
          </>
        ) : (
          <>
            <Skeleton className="h-6 w-56" />
            <Skeleton className="mt-2 h-[22px] w-20" />
          </>
        )
      }
      footer={edit && !missing ? <EditActions edit={edit} onChanged={changed} onDeleted={() => (onChanged(), onClose())} /> : undefined}
    >
      {missing ? (
        <EmptyState icon={FileQuestion} title="This edit no longer exists" description="It may have been deleted. Close this panel to see the list." action={<Button variant="outline" onClick={onClose}>Close</Button>} />
      ) : !edit ? (
        error ? (
          <Alert variant="error" title="This edit could not be loaded" action={<Button variant="outline" size="sm" onClick={() => void reload()}>Try again</Button>}>
            {error}
          </Alert>
        ) : (
          <>
            <Skeleton className="h-[74px] w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-9 w-80" />
            <Skeleton className="h-64 w-full" />
          </>
        )
      ) : (
        <>
          <EditStatus edit={edit} />
          <EditSummary edit={edit} />
          <EditStrip edit={edit} />
          <EditTabs edit={edit} save={save} send={send} reload={changed} />
        </>
      )}
    </Sheet>
  );
}
