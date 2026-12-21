import { DEFAULT_BROLL_FRAME, type BrollFrame } from "./settings";

/**
 * Where a b-roll clip lands in the film, in film pixels. The render (FFmpeg scale + crop + overlay) and the
 * editor's live preview both use this, so the preview shows exactly what will be rendered.
 *
 * The box is `scale` of the frame, centred at (x, y). The clip is scaled to cover the box `zoom` times over,
 * then the box shows the part around the focus point, never past the clip's edges.
 */
export function brollGeometry(frame: Partial<BrollFrame> | null | undefined, W: number, H: number, mediaW: number, mediaH: number) {
  const f = { ...DEFAULT_BROLL_FRAME, ...frame };
  const bw = Math.round(W * f.scale);
  const bh = Math.round(H * f.scale);
  const s = Math.max((bw * f.zoom) / mediaW, (bh * f.zoom) / mediaH);
  const iw = mediaW * s;
  const ih = mediaH * s;
  const cropX = Math.min(Math.max(0, iw * f.focusX - bw / 2), iw - bw);
  const cropY = Math.min(Math.max(0, ih * f.focusY - bh / 2), ih - bh);
  return {
    box: { left: Math.round(f.x * W - bw / 2), top: Math.round(f.y * H - bh / 2), width: bw, height: bh },
    media: { width: iw, height: ih, left: -cropX, top: -cropY },
    fullScreen: f.scale >= 0.99,
  };
}

/**
 * BG cut's b-roll band: the picture covers the frame's full width from the top down to `bottom`, solid to `solid`,
 * then fading into the room (BGCUT.broll; shared here so the editor's preview draws the same band).
 */
export const BGCUT_BAND = { bottom: 1060, solid: 700 } as const;

/** A crop of the clip (its baked-in borders taken off), in the clip's own pixels. */
export type MediaCrop = { w: number; h: number; x: number; y: number };

/**
 * Where a BG cut b-roll lands: always filling the band (size and box position do not apply), with the editor's zoom
 * and choice of which part shows. `mediaW` × `mediaH` is the picture after its borders are cut off.
 */
export function bgcutGeometry(frame: Partial<BrollFrame> | null | undefined, mediaW: number, mediaH: number) {
  return brollGeometry({ ...frame, scale: 1, x: 0.5, y: 0.5 }, 1080, BGCUT_BAND.bottom, mediaW, mediaH);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The frame after dragging the preview by (dx, dy) film pixels from `from`. "box" moves an inset b-roll (kept
 * inside the film); "picture" pans the clip inside its box: the picture follows the pointer, so dragging right
 * shows more of its left side. Panning only goes as far as the clip reaches (zoom in for more room).
 */
export function dragBroll(from: BrollFrame, mode: "box" | "picture", dx: number, dy: number, W: number, H: number, mediaW: number, mediaH: number): BrollFrame {
  if (mode === "box") {
    if (from.scale >= 0.99) return from;
    const half = from.scale / 2;
    return { ...from, x: r3(clamp(from.x + dx / W, half, 1 - half)), y: r3(clamp(from.y + dy / H, half, 1 - half)) };
  }
  const g = brollGeometry(from, W, H, mediaW, mediaH);
  const focus = (crop: number, d: number, inner: number, box: number, was: number) =>
    // Four decimals: on a wide clip one thousandth of its width is several pixels.
    inner - box < 1 ? was : Math.round(((clamp(crop - d, 0, inner - box) + box / 2) / inner) * 10000) / 10000;
  return {
    ...from,
    focusX: focus(-g.media.left, dx, g.media.width, g.box.width, from.focusX),
    focusY: focus(-g.media.top, dy, g.media.height, g.box.height, from.focusY),
  };
}
