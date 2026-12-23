"use client";

import { useEffect, useRef, useState } from "react";
import { BGCUT_BAND, bgcutGeometry, brollGeometry, dragBroll, type MediaCrop } from "@/lib/render/broll-frame";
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
  /**
   * BG cut: the picture fills the top band and fades into the room, behind the doctor (`cutout`: the doctor cut out of
   * a frame, laid on top); `borders` gives the clip's baked-in borders, cut off as the render does.
   */
  bgcut?: { cutout: string; borders: string } | null;
};

/** The film frame in miniature, laid out with the same numbers the render uses. Drag to place the b-roll. */
export function BrollPreview({ format, frame, src, kind, background, width, onFrame, bgcut }: Props) {
  const W = format === "short" ? 1080 : 1920;
  const H = format === "short" ? 1920 : 1080;
  const k = width / W;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // BG cut: the clip's borders (undefined while asked for), and whether the doctor's cut-out has come.
  const [crop, setCrop] = useState<MediaCrop | null | undefined>(bgcut ? undefined : null);
  const [cutout, setCutout] = useState(false);
  useEffect(() => {
    if (!bgcut) return;
    let live = true;
    fetch(bgcut.borders)
      .then((r) => (r.ok ? r.json() : { crop: null }))
      .then((j: { crop: MediaCrop | null }) => live && setCrop(j.crop))
      .catch(() => live && setCrop(null));
    return () => {
      live = false;
    };
  }, [bgcut?.borders]); // eslint-disable-line react-hooks/exhaustive-deps
  // The picture the render frames: the clip without its borders.
  const eff = size && crop !== undefined ? (crop ? { w: crop.w, h: crop.h } : size) : null;
  const g = eff ? (bgcut ? bgcutGeometry(frame, eff.w, eff.h) : brollGeometry(frame, W, H, eff.w, eff.h)) : null;
  const drag = useRef<{ x: number; y: number; from: BrollFrame; pan: boolean; moving: boolean } | null>(null);
  // The whole clip drawn so its border-free part lands where the render puts it.
  const s = g && eff && size ? g.media.width / eff.w : 0;
  const media = {
    position: "absolute" as const,
    left: g ? (g.media.left - (crop?.x ?? 0) * s) * k : 0,
    top: g ? (g.media.top - (crop?.y ?? 0) * s) * k : 0,
    width: g && size ? size.w * s * k : "100%",
    height: g && size ? size.h * s * k : "100%",
    maxWidth: "none",
    objectFit: "fill" as const,
    visibility: (g ? "visible" : "hidden") as "visible" | "hidden",
  };
  const draggable = !!onFrame && !!eff;
  // The mouse wheel (or a two-finger pinch) over the picture zooms it, 1× to 4×, like a map (2026-12-22).
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ frame, onFrame });
  useEffect(() => {
    latest.current = { frame, onFrame };
  });
  useEffect(() => {
    const el = box.current;
    if (!el || !draggable) return;
    const wheel = (e: WheelEvent) => {
      const { frame: f, onFrame: set } = latest.current;
      if (!set) return;
      e.preventDefault();
      const zoom = Math.min(4, Math.max(1, f.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
      set({ ...f, zoom: Math.round(zoom * 100) / 100 });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [draggable]);
  const band = bgcut ? { left: 0, top: 0, width: W * k, height: BGCUT_BAND.bottom * k } : null;
  const fadeFrom = `${((BGCUT_BAND.solid / BGCUT_BAND.bottom) * 100).toFixed(1)}%`;

  return (
    <div
      ref={box}
      className={cn("group relative shrink-0 touch-none overflow-hidden rounded-md bg-black select-none", draggable && "cursor-grab active:cursor-grabbing")}
      style={{ width, height: (H * width) / W }}
      title={draggable ? (bgcut || g?.fullScreen ? "Drag to move the picture, scroll to zoom" : "Drag to move the b-roll, Shift-drag to move the picture inside it, scroll to zoom") : undefined}
      onPointerDown={(e) => {
        if (!draggable) return;
        drag.current = { x: e.clientX, y: e.clientY, from: frame, pan: !!bgcut || !!g?.fullScreen || e.shiftKey, moving: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !eff || !onFrame) return;
        // A click (or a hand that shakes a little) moves nothing: dragging starts after 4 px.
        if (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
        d.moving = true;
        // Screen pixels → film pixels.
        const dx = (e.clientX - d.x) / k, dy = (e.clientY - d.y) / k;
        if (bgcut) {
          // BG cut: the picture pans inside its band (size and box position do not apply).
          const moved = dragBroll({ ...d.from, scale: 1, x: 0.5, y: 0.5 }, "picture", dx, dy, W, BGCUT_BAND.bottom, eff.w, eff.h);
          return onFrame({ ...d.from, focusX: moved.focusX, focusY: moved.focusY });
        }
        onFrame(dragBroll(d.from, d.pan ? "picture" : "box", dx, dy, W, H, eff.w, eff.h));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={background} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" />
      <div
        className="pointer-events-none absolute overflow-hidden"
        style={
          band
            ? { ...band, maskImage: `linear-gradient(to bottom, #000 ${fadeFrom}, transparent 100%)`, WebkitMaskImage: `linear-gradient(to bottom, #000 ${fadeFrom}, transparent 100%)` }
            : g
              ? { left: g.box.left * k, top: g.box.top * k, width: g.box.width * k, height: g.box.height * k }
              : { inset: 0 }
        }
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
      {bgcut && (
        // The doctor in front of the picture, as in the film.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={bgcut.cutout}
          alt=""
          draggable={false}
          className={cn("pointer-events-none absolute inset-0 size-full transition-opacity", cutout ? "opacity-100" : "opacity-0")}
          onLoad={() => setCutout(true)}
        />
      )}
      {draggable && (
        <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded-xs bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
          Drag · scroll to zoom
        </span>
      )}
    </div>
  );
}
