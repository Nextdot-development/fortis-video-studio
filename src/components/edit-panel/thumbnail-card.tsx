"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AutosaveBar } from "@/components/autosave-bar";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import type { Edit } from "@/lib/edits";
import {
  DEFAULT_THUMBNAIL_FRAME,
  isDefaultFrame,
  THUMBNAIL_ZOOM,
  thumbnailBox,
  thumbnailFrameOf,
  type ThumbnailFrame,
} from "@/lib/render/thumbnail-frame";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { cn } from "@/lib/utils";

type Props = {
  edit: FullEdit;
  onChanged: () => void;
  save: (patch: Partial<Edit>) => Promise<true | string>;
};

/** The edit's optional thumbnail: shown, replaced, downloaded or removed. It is embedded in the film as its cover. */
export function ThumbnailCard({ edit, onChanged, save }: Props) {
  // How it sits in the film's frame: dragged and zoomed on the picture itself, saved by itself.
  const savedFrame = thumbnailFrameOf(edit.settings);
  const [tf, setTf] = useState<ThumbnailFrame>(savedFrame);
  const auto = useAutosave({
    value: tf,
    saved: savedFrame,
    save: (f) => save({ settings: { thumbnailFrame: f } } as Partial<Edit>),
  });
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
        body: JSON.stringify({
          file: { upload: result.upload, name: result.name },
        }),
      }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (!live) return;
      setSaving(false);
      uploads.remove(item.key);
      if (res?.ok) {
        toast.success(has ? "Thumbnail replaced." : "Thumbnail added.");
        onChanged();
      } else
        toast.error(
          body.error ?? "The thumbnail could not be saved. Try again.",
        );
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per finished upload
  }, [item?.result]);

  async function remove() {
    setSaving(true);
    const res = await fetch(`/api/edits/${edit.id}/thumbnail`, {
      method: "DELETE",
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      toast.success("Thumbnail removed.");
      onChanged();
    } else toast.error("The thumbnail could not be removed. Try again.");
  }

  const busy = saving || uploads.busy;
  const box = edit.format === "long" ? { w: 288, h: 162 } : { w: 144, h: 256 };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thumbnail</CardTitle>
        <CardAction>
          <Badge tone={has ? "info" : "idle"}>
            {has ? "Added" : "Optional"}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 @c2:flex-row @c2:items-start">
          {has && !busy ? (
            <ThumbnailFramer
              src={src}
              frame={tf}
              onFrame={locked ? undefined : setTf}
              width={box.w}
              height={box.h}
              format={edit.format === "long" ? "long" : "short"}
            />
          ) : (
            <div
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm border bg-muted"
              style={{ width: box.w, height: box.h }}
            >
              {busy ? (
                <Loader2
                  className="size-4 animate-spin text-muted-foreground"
                  aria-label="Saving the thumbnail"
                />
              ) : (
                <ImagePlus
                  className="size-5 text-muted-foreground"
                  aria-hidden
                />
              )}
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => input.current?.click()}
                disabled={busy || locked}
              >
                <ImagePlus /> {has ? "Change" : "Upload"}
              </Button>
              {has && (
                <>
                  <Button size="sm" variant="ghost" asChild>
                    <a href={`/api/edits/${edit.id}/thumbnail?download=1`}>
                      <Download /> Download
                    </a>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void remove()}
                    disabled={busy || locked}
                  >
                    <Trash2 /> Remove
                  </Button>
                </>
              )}
            </div>
            {has && (
              <div className="flex w-64 flex-col gap-2">
                <div className="flex justify-between">
                  <Label>Zoom</Label>
                  <span className="text-13 text-muted-foreground tabular-nums">
                    {tf.zoom.toFixed(1)}×
                  </span>
                </div>
                <Slider
                  aria-label="Thumbnail zoom"
                  min={THUMBNAIL_ZOOM.min}
                  max={THUMBNAIL_ZOOM.max}
                  step={0.05}
                  value={[tf.zoom]}
                  disabled={locked}
                  onValueChange={([v]) => setTf((f) => ({ ...f, zoom: v }))}
                />
                {!isDefaultFrame(tf) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    disabled={locked}
                    onClick={() => setTf(DEFAULT_THUMBNAIL_FRAME)}
                  >
                    <RotateCcw /> Reset
                  </Button>
                )}
              </div>
            )}
            {has && edit.status === "done" && (
              <p className="text-xs text-muted-foreground">
                Render again to put a new thumbnail into the film.
              </p>
            )}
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
        </div>
        {has && (
          <AutosaveBar
            state={auto}
            rendered={edit.status === "done"}
            onReset={() => setTf(savedFrame)}
            resetLabel="Undo"
          />
        )}
      </CardContent>
    </Card>
  );
}

/** The thumbnail in the film's frame: drag to choose which part shows, scroll (or pinch) to zoom. */
function ThumbnailFramer({
  src,
  frame,
  onFrame,
  width,
  height,
  format,
}: {
  src: string;
  frame: ThumbnailFrame;
  onFrame?: (f: ThumbnailFrame) => void;
  width: number;
  height: number;
  format: "short" | "long";
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const latest = useRef({ frame, onFrame });
  useEffect(() => {
    latest.current = { frame, onFrame };
  });
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const wheel = (e: WheelEvent) => {
      const { frame: f, onFrame: set } = latest.current;
      if (!set) return;
      e.preventDefault();
      set({
        ...f,
        zoom:
          Math.round(
            Math.min(
              THUMBNAIL_ZOOM.max,
              Math.max(
                THUMBNAIL_ZOOM.min,
                f.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)),
              ),
            ) * 100,
          ) / 100,
      });
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, []);
  const drag = useRef<{ x: number; y: number; from: ThumbnailFrame } | null>(
    null,
  );
  // Laid out as the film frames it (thumbnailBox), at this size.
  const film = format === "long" ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 };
  const k = width / film.w;
  const b = size ? thumbnailBox(frame, film.w, film.h, size.w, size.h) : null;
  return (
    <div
      ref={el}
      className={cn(
        "group relative shrink-0 touch-none overflow-hidden rounded-sm border bg-muted select-none",
        onFrame && "cursor-grab active:cursor-grabbing",
      )}
      style={{ width, height }}
      title={
        onFrame
          ? "Drag to choose the part that shows, scroll to zoom"
          : undefined
      }
      onPointerDown={(e) => {
        if (!onFrame) return;
        drag.current = { x: e.clientX, y: e.clientY, from: frame };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !size || !onFrame) return;
        const bb = thumbnailBox(d.from, film.w, film.h, size.w, size.h);
        const room = { x: bb.width - film.w, y: bb.height - film.h };
        // Dragging the picture right shows more of its left: the part shown moves the other way.
        const x =
          room.x > 0.5
            ? Math.min(
                1,
                Math.max(0, d.from.x - (e.clientX - d.x) / k / room.x),
              )
            : d.from.x;
        const y =
          room.y > 0.5
            ? Math.min(
                1,
                Math.max(0, d.from.y - (e.clientY - d.y) / k / room.y),
              )
            : d.from.y;
        onFrame({
          ...d.from,
          x: Math.round(x * 1000) / 1000,
          y: Math.round(y * 1000) / 1000,
        });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Thumbnail"
        draggable={false}
        onLoad={(e) =>
          setSize({
            w: e.currentTarget.naturalWidth,
            h: e.currentTarget.naturalHeight,
          })
        }
        className="pointer-events-none absolute max-w-none"
        style={
          b
            ? {
                left: b.left * k,
                top: b.top * k,
                width: b.width * k,
                height: b.height * k,
              }
            : { inset: 0, width: "100%", height: "100%", objectFit: "cover" }
        }
      />
      {onFrame && (
        <span className="pointer-events-none absolute right-1 bottom-1 rounded-xs bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
          Drag · scroll to zoom
        </span>
      )}
    </div>
  );
}
