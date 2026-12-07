"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, CircleCheck, FileVideo, Image as ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import type { UploadItem } from "@/hooks/use-file-uploads";
import { formatBytes } from "@/lib/client/upload";

type Props = {
  items: UploadItem[];
  onRemove: (key: string) => void;
  onMove?: (key: string, by: -1 | 1) => void;
};

const isImage = (name: string) => /\.(jpe?g|png|webp|gif|heic|avif|bmp)$/i.test(name);

export function UploadList({ items, onRemove, onMove }: Props) {
  const [removing, setRemoving] = useState<UploadItem | null>(null);
  if (!items.length) return null;
  const ordered = onMove && items.length > 1;
  return (
    <>
    <ul className="space-y-2">
      {items.map((item, i) => (
        <li key={item.key} className="flex items-center gap-3 rounded-sm border bg-card p-2 pr-1">
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xs bg-muted">
            {item.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.preview} alt="" className="size-full object-cover" />
            ) : isImage(item.name) ? (
              <ImageIcon className="size-4 text-muted-foreground" />
            ) : (
              <FileVideo className="size-4 text-muted-foreground" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              {ordered && <span className="text-xs text-muted-foreground tabular-nums">{i + 1}.</span>}
              <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {item.error ? "" : item.result ? formatBytes(item.size) : `${Math.round(item.progress * 100)}% of ${formatBytes(item.size)}`}
              </span>
            </div>
            {item.error ? (
              <p className="text-13 text-destructive-hover">{item.error}</p>
            ) : (
              !item.result && <Progress value={item.progress * 100} className="mt-1.5" aria-label={`Uploading ${item.name}`} />
            )}
          </div>
          {item.result && <CircleCheck className="size-4 shrink-0 text-ok" aria-label="Uploaded" />}
          {ordered && (
            <>
              <Button type="button" variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => onMove(item.key, -1)} aria-label={`Move ${item.name} up`}>
                <ArrowUp />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" disabled={i === items.length - 1} onClick={() => onMove(item.key, 1)} aria-label={`Move ${item.name} down`}>
                <ArrowDown />
              </Button>
            </>
          )}
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => (item.error ? onRemove(item.key) : setRemoving(item))} aria-label={`Remove ${item.name}`}>
            <X />
          </Button>
        </li>
      ))}
    </ul>
    <ConfirmDialog
      open={!!removing}
      title={`Remove ${removing?.name ?? "this file"}?`}
      description={
        removing?.result
          ? "The uploaded file is taken out of this edit. You would have to upload it again to use it."
          : "The upload stops and what has arrived so far is thrown away."
      }
      confirmLabel="Remove file"
      onClose={() => setRemoving(null)}
      onConfirm={() => {
        if (removing) onRemove(removing.key);
      }}
    />
    </>
  );
}
