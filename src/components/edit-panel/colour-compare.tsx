"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** How closely the Before and After pictures are looked at: both always show the same part. */
export type Look = { zoom: number; x: number; y: number };
const FAR: Look = { zoom: 1, x: 0.5, y: 0.5 };
const MAX = 6;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

type Picture = { label: string; src: (full: boolean) => string };

/**
 * Before and After side by side for a close look (the user, 2026-12-22): scroll on either picture to zoom in where the
 * pointer is, drag to move, double-click to see it whole. Both pictures move together, so the same spot is compared.
 * Enlarge shows them big over the page.
 */
export function ColourCompare({
  pictures,
  frame,
  wide,
}: {
  pictures: Picture[];
  frame: { w: number; h: number };
  wide: boolean;
}) {
  const [look, setLook] = useState<Look>(FAR);
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (!big) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [big]);

  const zoomBy = (f: number) =>
    setLook((l) => ({
      ...l,
      zoom: clamp(Math.round(l.zoom * f * 100) / 100, 1, MAX),
    }));
  const controls = (
    <div className="flex items-center gap-1">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Zoom out"
        disabled={look.zoom <= 1}
        onClick={() => zoomBy(1 / 1.5)}
      >
        <Minus />
      </Button>
      <button
        type="button"
        className="w-11 text-center text-13 text-muted-foreground tabular-nums"
        onClick={() => setLook(FAR)}
        title="See it whole"
      >
        {look.zoom.toFixed(1)}×
      </button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Zoom in"
        disabled={look.zoom >= MAX}
        onClick={() => zoomBy(1.5)}
      >
        <Plus />
      </Button>
    </div>
  );

  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-4">
          {pictures.map((p) => (
            <figure key={p.label} className="min-w-0">
              <Closeup
                src={p.src}
                alt={`${p.label} grading`}
                look={look}
                onLook={setLook}
                width={frame.w}
                height={frame.h}
              />
              <figcaption className="mt-1.5 text-xs text-muted-foreground">
                {p.label}
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="flex items-center justify-between">
          {controls}
          <Button size="sm" variant="ghost" onClick={() => setBig(true)}>
            <Maximize2 /> Enlarge
          </Button>
        </div>
      </div>
      {/* Over the whole page, outside the card (which would otherwise hold it in). */}
      {big &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex flex-col bg-background p-6"
            role="dialog"
            aria-modal
            aria-label="Close look"
          >
            <div className="mb-4 flex items-center justify-between">
              {controls}
              <Button size="sm" variant="ghost" onClick={() => setBig(false)}>
                <X /> Close
              </Button>
            </div>
            <BigPictures
              pictures={pictures}
              look={look}
              onLook={setLook}
              wide={wide}
            />
          </div>,
          document.body,
        )}
    </>
  );
}

/** The pictures as large as the screen allows, side by side. */
function BigPictures({
  pictures,
  look,
  onLook,
  wide,
}: {
  pictures: Picture[];
  look: Look;
  onLook: (l: Look | ((l: Look) => Look)) => void;
  wide: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const measure = () =>
      setRoom({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const gap = 24,
    caption = 28;
  const ratio = wide ? 16 / 9 : 9 / 16;
  const size = room
    ? (() => {
        const w = Math.min(
          (room.w - gap * (pictures.length - 1)) / pictures.length,
          (room.h - caption) * ratio,
        );
        return { w: Math.floor(w), h: Math.floor(w / ratio) };
      })()
    : null;
  return (
    <div
      ref={el}
      className="flex min-h-0 flex-1 items-start justify-center"
      style={{ gap }}
    >
      {size &&
        pictures.map((p) => (
          <figure key={p.label}>
            <Closeup
              src={p.src}
              alt={`${p.label} grading, enlarged`}
              look={look}
              onLook={onLook}
              width={size.w}
              height={size.h}
              full
            />
            <figcaption className="mt-1.5 text-13 text-muted-foreground">
              {p.label}
            </figcaption>
          </figure>
        ))}
    </div>
  );
}

/** One picture: zoomed and moved as `look` says; scroll, drag and double-click change it. */
function Closeup({
  src,
  alt,
  look,
  onLook,
  width,
  height,
  full,
}: {
  src: (full: boolean) => string;
  alt: string;
  look: Look;
  onLook: (l: Look | ((l: Look) => Look)) => void;
  width: number;
  height: number;
  full?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const size = useRef({ width, height });
  useEffect(() => {
    size.current = { width, height };
  });
  // Scroll zooms in at the pointer: the spot under it stays put.
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = node.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width,
        py = (e.clientY - r.top) / r.height;
      onLook((l) => {
        const zoom = clamp(
          l.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)),
          1,
          MAX,
        );
        if (zoom === l.zoom) return l;
        // The picture's point under the pointer, 0–1, before and after.
        const at = (z: number, f: number, p: number) => ((z - 1) * f + p) / z;
        const ux = at(l.zoom, l.x, px),
          uy = at(l.zoom, l.y, py);
        const fx = zoom > 1 ? clamp((ux * zoom - px) / (zoom - 1), 0, 1) : 0.5;
        const fy = zoom > 1 ? clamp((uy * zoom - py) / (zoom - 1), 0, 1) : 0.5;
        return { zoom: Math.round(zoom * 100) / 100, x: fx, y: fy };
      });
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [onLook]);
  const drag = useRef<{ x: number; y: number; from: Look } | null>(null);
  // A sharper picture once it is looked at closely.
  const sharp = full || look.zoom > 1.2;
  const [loaded, setLoaded] = useState<string | null>(null);
  const want = src(sharp);
  const shown = loaded && (loaded === want || !sharp) ? loaded : src(false);
  const w = width * look.zoom,
    h = height * look.zoom;
  return (
    <div
      ref={el}
      className={cn(
        "group relative shrink-0 touch-none overflow-hidden rounded-sm bg-muted select-none",
        look.zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
      )}
      style={{ width, height }}
      title="Scroll to zoom, drag to move, double-click to see it whole"
      onDoubleClick={() => onLook(FAR)}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, from: look };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.from.zoom <= 1) return;
        const { width: W, height: H } = size.current;
        const room = { x: W * (d.from.zoom - 1), y: H * (d.from.zoom - 1) };
        onLook({
          ...d.from,
          x: clamp(d.from.x - (e.clientX - d.x) / room.x, 0, 1),
          y: clamp(d.from.y - (e.clientY - d.y) / room.y, 0, 1),
        });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={shown}
        alt={alt}
        draggable={false}
        className="pointer-events-none absolute max-w-none"
        style={{
          width: w,
          height: h,
          left: -(w - width) * look.x,
          top: -(h - height) * look.y,
        }}
      />
      {/* The sharp picture loads out of sight, then takes over. */}
      {sharp && loaded !== want && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={want}
          alt=""
          aria-hidden
          className="hidden"
          onLoad={() => setLoaded(want)}
        />
      )}
      <span className="pointer-events-none absolute right-1 bottom-1 rounded-xs bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">
        Scroll to zoom · drag
      </span>
    </div>
  );
}
