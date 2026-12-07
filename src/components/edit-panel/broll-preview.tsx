"use client";

import { useRef, useState } from "react";
import { brollGeometry, dragBroll } from "@/lib/render/broll-frame";
import type { BrollFrame } from "@/lib/render/settings";
import { cn } from "@/lib/utils";

type Props = {
  format: "short" | "long";
  frame: BrollFrame;
  src: string;
  kind: "video" | "photo";
  background: string;
  width: number;
  /** Dragging changes the frame: an inset box moves; a full-screen clip (or Shift-drag) pans the picture inside. */
  onFrame?: (frame: BrollFrame) => void;
};

/** The film frame in miniature, laid out with the same numbers the render uses. Drag to place the b-roll. */
export function BrollPreview({ format, frame, src, kind, background, width, onFrame }: Props) {
  const W = format === "short" ? 1080 : 1920;
  const H = format === "short" ? 1920 : 1080;
  const k = width / W;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const g = size ? brollGeometry(frame, W, H, size.w, size.h) : null;
  const drag = useRef<{ x: number; y: number; from: BrollFrame; pan: boolean; moving: boolean } | null>(null);
  const media = {
    position: "absolute" as const,
    left: g ? g.media.left * k : 0,
    top: g ? g.media.top * k : 0,
    width: g ? g.media.width * k : "100%",
    height: g ? g.media.height * k : "100%",
    maxWidth: "none",
    objectFit: "fill" as const,
  };
  const draggable = !!onFrame && !!size;

  return (
    <div
      className={cn("relative shrink-0 touch-none overflow-hidden rounded-md bg-black select-none", draggable && "cursor-grab active:cursor-grabbing")}
      style={{ width, height: (H * width) / W }}
      title={draggable ? (g?.fullScreen ? "Drag to move the picture" : "Drag to move the b-roll; Shift-drag moves the picture inside it") : undefined}
      onPointerDown={(e) => {
        if (!draggable) return;
        drag.current = { x: e.clientX, y: e.clientY, from: frame, pan: !!g?.fullScreen || e.shiftKey, moving: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !size || !onFrame) return;
        // A click (or a hand that shakes a little) moves nothing: dragging starts after 4 px.
        if (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
        d.moving = true;
        // Screen pixels → film pixels.
        onFrame(dragBroll(d.from, d.pan ? "picture" : "box", (e.clientX - d.x) / k, (e.clientY - d.y) / k, W, H, size.w, size.h));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={background} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" />
      <div
        className="pointer-events-none absolute overflow-hidden"
        style={g ? { left: g.box.left * k, top: g.box.top * k, width: g.box.width * k, height: g.box.height * k } : { inset: 0 }}
      >
        {kind === "photo" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" draggable={false} style={media} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        ) : (
          <video
            src={src}
            muted
            loop
            autoPlay
            playsInline
            style={media}
            onLoadedMetadata={(e) => setSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
          />
        )}
      </div>
    </div>
  );
}
