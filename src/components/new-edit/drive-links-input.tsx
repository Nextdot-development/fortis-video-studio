"use client";

import { CircleCheck, CloudDownload, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useDriveLinks } from "@/hooks/use-drive-links";

type Props = {
  drive: ReturnType<typeof useDriveLinks>;
  /** Starts downloading every link straight away, joined in their order. */
  onDownload?: () => void;
};

/** One or more Google Drive links for the recording (its parts, in order), each checked before use. */
export function DriveLinksInput({ drive, onDownload }: Props) {
  const several = drive.links.length > 1;
  const files = drive.links.reduce((n, l) => n + (l.files?.length ?? 0), 0);
  return (
    <div className="space-y-3">
      <div>
        <p className="text-13 font-medium">{several ? "Drive links, in order" : "Drive file or folder link"}</p>
      </div>
      <ol className="space-y-2">
        {drive.links.map((l, i) => (
          <li key={l.key}>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void drive.check(l.key, l.url);
              }}
            >
              {several && <span className="w-5 shrink-0 text-right text-13 text-muted-foreground tabular-nums">{i + 1}.</span>}
              <Input
                value={l.url}
                onChange={(e) => drive.setUrl(l.key, e.target.value)}
                // Checked by itself; leaving the box checks a link that does not look like Drive's (to say why).
                onBlur={() => l.url.trim() && !l.files && !l.checking && !l.error && void drive.check(l.key, l.url)}
                placeholder="https://drive.google.com/…"
                aria-label={`Drive link ${i + 1}`}
                aria-invalid={!!l.error}
              />
              {l.checking && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label="Checking the link" />}
              {(several || l.url) && (
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove link ${i + 1}`} onClick={() => drive.remove(l.key)}>
                  <X />
                </Button>
              )}
            </form>
            {l.error && <p className={`mt-1 text-13 text-destructive-hover ${several ? "pl-7" : ""}`}>{l.error}</p>}
            {l.offline && <p className={`mt-1 text-13 text-muted-foreground ${several ? "pl-7" : ""}`}>No internet now: the link is kept, and its files download by themselves once the computer is back online.</p>}
            {l.files && !l.offline && (
              <p className={`mt-1 flex items-center gap-1.5 text-13 text-[#15803d] ${several ? "pl-7" : ""}`}>
                <CircleCheck className="size-3.5" />
                {l.files.length === 1 ? (l.files[0].name ? l.files[0].name : "File found.") : `${l.files.length} files found.`}
              </p>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={drive.add}>
          <Plus /> Add another link
        </Button>
        {onDownload && drive.ready && !drive.offline && (
          <Button type="button" variant="outline" size="sm" onClick={onDownload}>
            <CloudDownload /> Download now{files > 1 ? ` (${files} files, joined in order)` : ""}
          </Button>
        )}
      </div>
      {drive.ready && !onDownload && <p className="text-13 text-muted-foreground">They download on the server when you create the edit.</p>}
    </div>
  );
}
