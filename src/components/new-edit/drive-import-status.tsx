"use client";

import { CircleCheck, CloudDownload, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { useDriveImport } from "@/hooks/use-drive-import";
import { formatBytes } from "@/lib/client/upload";

type Props = { imp: ReturnType<typeof useDriveImport>; onCancel: () => void };

/** The recording downloading from Google Drive: one row per file, with progress, then a tick. */
export function DriveImportStatus({ imp, onCancel }: Props) {
  if (imp.error)
    return (
      <Alert variant="error" title="The download from Google Drive failed" action={<Button variant="outline" size="sm" onClick={onCancel}>Dismiss</Button>}>
        {imp.error}
      </Alert>
    );
  const files = imp.job?.files ?? [];
  return (
    <div className="flex flex-col gap-2 rounded-sm border p-3">
      <div className="flex items-center gap-2 text-sm">
        {imp.ready ? <CircleCheck className="size-4 text-ok" /> : <CloudDownload className="size-4 text-muted-foreground" />}
        <span className="min-w-0 flex-1 font-medium">
          {imp.ready ? "Downloaded from Google Drive" : imp.starting ? "Starting the download…" : "Downloading from Google Drive"}
        </span>
        {!imp.ready && imp.progress !== null && <span className="text-13 text-muted-foreground tabular-nums">{Math.round(imp.progress * 100)}%</span>}
        <Button variant="ghost" size="icon-sm" onClick={onCancel} aria-label={imp.ready ? "Remove the downloaded recording" : "Stop the download"}>
          <X />
        </Button>
      </div>
      {files.map((f, i) => (
        <div key={i} className="pl-6">
          <div className="flex items-baseline gap-2 text-13">
            <span className="min-w-0 flex-1 truncate">{f.name || "Recording"}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {f.total ? `${formatBytes(f.received)} of ${formatBytes(f.total)}` : f.received ? formatBytes(f.received) : "waiting"}
            </span>
          </div>
          {!imp.ready && <Progress className="mt-1" value={f.total ? (f.received / f.total) * 100 : 0} aria-label={`Downloading ${f.name}`} />}
        </div>
      ))}
    </div>
  );
}
