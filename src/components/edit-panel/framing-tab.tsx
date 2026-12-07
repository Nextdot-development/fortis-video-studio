"use client";

import { useEffect, useRef, useState } from "react";
import { AutosaveBar } from "@/components/autosave-bar";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import type { Edit } from "@/lib/edits";
import { clock } from "@/lib/client/time";
import { CANVAS, DEFAULT_FRAMING, MAX_ZOOM, withDefaults, type Framing } from "@/lib/render/settings";
import { cn } from "@/lib/utils";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

/** Zoom and position of the doctor's shot, previewed by the same filter as the render. */
export function FramingTab({ edit, save }: Props) {
  const saved = withDefaults(edit.settings as never).framing;
  const [framing, setFraming] = useState<Framing>(saved);
  const [shown, setShown] = useState<Framing>(saved);
  const duration = edit.recording?.duration ?? 2;
  const [t, setT] = useState(Math.min(duration / 3, 20));
  const auto = useAutosave({ value: framing, saved, save: (f) => save({ settings: { framing: f } }) });
  const changed = framing.zoom !== 1 || framing.x !== 0.5 || framing.y !== 0.5;
  const hasRaw = !!edit.recording?.path;

  useEffect(() => {
    const timer = setTimeout(() => setShown(framing), 250);
    return () => clearTimeout(timer);
  }, [framing]);

  // Room to move: the recording is scaled to fill the film `zoom` times over; whatever sticks out can be panned.
  const { w: W, h: H } = CANVAS[edit.format ?? "long"];
  const rw = edit.recording?.width ?? W;
  const rh = edit.recording?.height ?? H;
  const s = Math.max((W * framing.zoom) / rw, (H * framing.zoom) / rh);
  const room = { x: rw * s - W > 1, y: rh * s - H > 1 };

  const set = (p: Partial<Framing>) => setFraming((f) => ({ ...f, ...p }));

  // How far the crop can travel, in film pixels, at the current zoom.
  const travel = { x: Math.max(0, rw * s - W), y: Math.max(0, rh * s - H) };
  // The picture on screen is for `shown`; until the new frame arrives, shift it by the difference (as a share of
  // the frame) so dragging and sliding move it instantly.
  const sameZoom = Math.abs(shown.zoom - framing.zoom) < 0.001;
  const shift = sameZoom ? { x: (-(framing.x - shown.x) * travel.x * 100) / W, y: (-(framing.y - shown.y) * travel.y * 100) / H } : { x: 0, y: 0 };
  const drag = useRef<{ x: number; y: number; from: Framing; width: number; height: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!room.x && !room.y) return;
    const box = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, from: framing, width: box.width, height: box.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // Dragging the picture right shows more of its left side: the crop moves left.
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    const dx = ((e.clientX - d.x) * W) / d.width;
    const dy = ((e.clientY - d.y) * H) / d.height;
    set({
      ...(room.x ? { x: Math.round(clamp01(d.from.x - dx / travel.x) * 1000) / 1000 } : {}),
      ...(room.y ? { y: Math.round(clamp01(d.from.y - dy / travel.y) * 1000) / 1000 } : {}),
    });
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const url = `/api/edits/${edit.id}/frame?t=${t.toFixed(1)}&zoom=${shown.zoom}&x=${shown.x}&y=${shown.y}`;
  const frame = edit.format === "short" ? "aspect-[9/16] h-96" : "aspect-video w-full max-w-xl";

  const sliders: { key: keyof Framing; label: string; min: number; max: number; step: number; left: string; right: string; value: string; disabled?: boolean }[] = [
    { key: "zoom", label: "Zoom", min: 1, max: MAX_ZOOM, step: 0.01, left: "Whole frame", right: "Closer", value: `${framing.zoom.toFixed(2)}×` },
    { key: "x", label: "Position across", min: 0, max: 1, step: 0.005, left: "Left", right: "Right", value: `${Math.round((framing.x - 0.5) * 200)}`, disabled: !room.x },
    { key: "y", label: "Position up and down", min: 0, max: 1, step: 0.005, left: "Up", right: "Down", value: `${Math.round((framing.y - 0.5) * 200)}`, disabled: !room.y },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Framing</CardTitle>
        <CardAction>
          <Badge tone={changed ? "info" : "idle"}>{changed ? "Adjusted" : "Centred, no zoom"}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-6 @c2:flex-row">
          <figure className="shrink-0">
            {hasRaw ? (
              <div
                className={cn(frame, "relative touch-none overflow-hidden rounded-sm bg-muted select-none", (room.x || room.y) && "cursor-grab active:cursor-grabbing")}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                title={room.x || room.y ? "Drag to move the picture" : "Zoom in to move the picture"}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt="Framed doctor"
                  draggable={false}
                  className="pointer-events-none size-full object-cover"
                  style={{ transform: `translate(${shift.x}%, ${shift.y}%)` }}
                />
                {/* Centre guides: line the doctor up on the middle line. */}
                <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/70 mix-blend-difference" aria-hidden />
                <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40 mix-blend-difference" aria-hidden />
              </div>
            ) : (
              <div className={cn(frame, "flex items-center justify-center rounded-sm bg-muted p-4 text-center text-13 text-muted-foreground")}>
                No preview: the raw recording was deleted
              </div>
            )}
            <figcaption className="mt-1.5 text-xs text-muted-foreground">
              {room.x || room.y ? "Drag the picture to place the doctor on the middle line." : "The middle line marks the centre of the film."}
            </figcaption>
          </figure>
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            {hasRaw && (
              <div>
                <div className="mb-2 flex justify-between">
                  <Label>Preview moment</Label>
                  <span className="text-13 text-muted-foreground tabular-nums">{clock(t)}</span>
                </div>
                <Slider aria-label="Preview moment" min={0} max={Math.max(1, duration - 0.5)} step={0.5} value={[t]} onValueChange={([v]) => setT(v)} />
              </div>
            )}
            {sliders.map((c) => (
              <div key={c.key} onDoubleClick={() => set({ [c.key]: DEFAULT_FRAMING[c.key] })} title="Double-click to reset">
                <div className="mb-2 flex justify-between">
                  <Label>{c.label}</Label>
                  <span className="text-13 text-muted-foreground tabular-nums">{c.value}</span>
                </div>
                <Slider aria-label={c.label} min={c.min} max={c.max} step={c.step} value={[framing[c.key]]} disabled={c.disabled} onValueChange={([v]) => set({ [c.key]: v })} />
                <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                  <span>{c.left}</span>
                  <span>{c.right}</span>
                </div>
              </div>
            ))}
            <p className="text-13 text-muted-foreground">
              {!room.x || !room.y
                ? `The picture already fills the film ${!room.x && !room.y ? "both ways" : !room.x ? "side to side" : "top to bottom"}; zoom in to move it that way. `
                : ""}
              Zooming past about 1.5× makes the picture softer. Double-click a slider to reset it.
            </p>
          </div>
        </div>
        <AutosaveBar state={auto} rendered={edit.status === "done"} onReset={() => setFraming(DEFAULT_FRAMING)} resetLabel="Reset framing" />
      </CardContent>
    </Card>
  );
}
