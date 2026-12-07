"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { THUMBNAIL_HINT } from "@/components/new-edit/thumbnail-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FullEdit } from "@/hooks/use-edit";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { cn } from "@/lib/utils";

type Props = { edit: FullEdit; onChanged: () => void };

/** The edit's optional thumbnail: shown, replaced, downloaded or removed. It is embedded in the film as its cover. */
export function ThumbnailCard({ edit, onChanged }: Props) {
  const uploads = useFileUploads("thumbnail");
  const input = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const item = uploads.items[0];
  const has = !!edit.thumbnail_path;
  const locked = edit.status === "rendering" || edit.status === "preparing";
  const src = `/api/edits/${edit.id}/thumbnail?v=${encodeURIComponent(edit.updated_at)}`;

  // As soon as the image is uploaded, it becomes the thumbnail.
  useEffect(() => {
    const result = item?.result;
    if (!result) return;
    let live = true;
    void (async () => {
      setSaving(true);
      const res = await fetch(`/api/edits/${edit.id}/thumbnail`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ file: { upload: result.upload, name: result.name } }),
      }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (!live) return;
      setSaving(false);
      uploads.remove(item.key);
      if (res?.ok) {
        toast.success(has ? "Thumbnail replaced." : "Thumbnail added.");
        onChanged();
      } else toast.error(body.error ?? "The thumbnail could not be saved. Try again.");
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per finished upload
  }, [item?.result]);

  async function remove() {
    setSaving(true);
    const res = await fetch(`/api/edits/${edit.id}/thumbnail`, { method: "DELETE" }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      toast.success("Thumbnail removed.");
      onChanged();
    } else toast.error("The thumbnail could not be removed. Try again.");
  }

  const busy = saving || uploads.busy;
  const frame = edit.format === "long" ? "aspect-video w-56" : "aspect-[9/16] w-28";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thumbnail</CardTitle>
        <CardAction>
          <Badge tone={has ? "info" : "idle"}>{has ? "Added" : "Optional"}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 @c2:flex-row @c2:items-start">
        <div className={cn(frame, "flex shrink-0 items-center justify-center overflow-hidden rounded-sm border bg-muted")}>
          {busy ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Saving the thumbnail" />
          ) : has ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="Thumbnail" className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-5 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-13 text-muted-foreground">
            {has ? "Saved inside the film as its cover picture, and ready to upload with it." : "No thumbnail. Add one to keep it with this edit; the film is made either way."}
          </p>
          <p className="text-xs text-muted-foreground">{THUMBNAIL_HINT}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy || locked}>
              <ImagePlus /> {has ? "Change" : "Upload"}
            </Button>
            {has && (
              <>
                <Button size="sm" variant="ghost" asChild>
                  <a href={`/api/edits/${edit.id}/thumbnail?download=1`}>
                    <Download /> Download
                  </a>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={busy || locked}>
                  <Trash2 /> Remove
                </Button>
              </>
            )}
          </div>
          {has && edit.status === "done" && <p className="text-xs text-muted-foreground">Render again to put a new thumbnail into the film.</p>}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) uploads.add(files.slice(0, 1), true);
            e.target.value = "";
          }}
        />
      </CardContent>
    </Card>
  );
}
