"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrandUploadButton } from "@/components/brand/brand-upload-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Slot } from "@/lib/brand/manage";

export const brandFileUrl = (rel: string, version = 0) => `/api/brand/file?path=${encodeURIComponent(rel)}&v=${version}`;

const ACCEPT = { image: "image/*", video: "video/*", audio: "audio/*" } as const;

/** Deletes a brand file a film can do without; true when it went. */
export async function deleteBrandFile(query: string, what: string): Promise<boolean> {
  const res = await fetch(`/api/brand/assets?${query}`, { method: "DELETE" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return toast.error(body.error ?? `${what} could not be deleted.`), false;
  toast.success(`Deleted ${what}.`);
  return true;
}

/** One brand file: what it looks or sounds like, and adding, replacing or (when films can do without it) deleting it. */
export function BrandSlot({ slot, label, version, onChanged, compact = false }: { slot: Slot; label?: string; version: number; onChanged: () => void; compact?: boolean }) {
  const [removing, setRemoving] = useState(false);
  const name = label ?? slot.label;
  const src = slot.file ? brandFileUrl(slot.file, version) : null;
  const size = compact ? "h-28" : "h-40";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <p className="text-sm font-medium">{name}</p>
        {!slot.file && (slot.required ? <Badge tone="bad">Missing</Badge> : <Badge tone="idle">None</Badge>)}
      </div>
      {src &&
        (slot.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={name} className={`${size} max-w-full self-start rounded-xs border bg-muted object-contain p-1`} />
        ) : slot.kind === "video" ? (
          <video src={src} className={`${size} max-w-full self-start rounded-xs border bg-black`} muted controls preload="metadata" aria-label={name} />
        ) : (
          <audio src={src} controls preload="none" className="h-8 w-64 max-w-full" aria-label={`Play ${name}`} />
        ))}
      {slot.hint && <p className="text-13 text-muted-foreground">{slot.hint}</p>}
      {slot.sameSize && slot.file && <p className="text-13 text-muted-foreground">A replacement must be the same size in pixels.</p>}
      <div className="flex flex-wrap gap-2">
        <BrandUploadButton
          label={slot.file ? "Replace" : "Add"}
          accept={ACCEPT[slot.kind]}
          target={{ slot: slot.id }}
          replaces={slot.file ? `It replaces the ${name.toLowerCase()} in every film rendered from now on.` : undefined}
          onDone={onChanged}
        />
        {slot.file && !slot.required && (
          <Button variant="ghost" size="sm" onClick={() => setRemoving(true)} aria-label={`Delete ${name}`}>
            <Trash2 /> Delete
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        title={`Delete the ${name.toLowerCase()}?`}
        description="It is deleted from the brand files. Films rendered from now on go without it."
        confirmLabel="Delete"
        onClose={() => setRemoving(false)}
        onConfirm={async () => {
          if (await deleteBrandFile(`slot=${encodeURIComponent(slot.id)}`, `the ${name.toLowerCase()}`)) onChanged();
        }}
      />
    </div>
  );
}
