/**
 * Where the thumbnail sits in the film's frame (the user, 2026-12-22: it can be adjusted, as b-roll can): how far it is
 * zoomed in, and which part shows (0–1 across and down; 0.5 is the middle). It always fills the frame. Safe in the
 * browser; the same numbers frame it in the editor and in the film.
 */
export type ThumbnailFrame = { zoom: number; x: number; y: number };
export const DEFAULT_THUMBNAIL_FRAME: ThumbnailFrame = { zoom: 1, x: 0.5, y: 0.5 };
export const THUMBNAIL_ZOOM = { min: 1, max: 4 } as const;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** The edit's thumbnail frame (settings.thumbnailFrame), its values kept in range. */
export function thumbnailFrameOf(settings: unknown): ThumbnailFrame {
  const f = (settings as { thumbnailFrame?: Partial<ThumbnailFrame> } | null)?.thumbnailFrame;
  const d = DEFAULT_THUMBNAIL_FRAME;
  return { zoom: clamp(f?.zoom, THUMBNAIL_ZOOM.min, THUMBNAIL_ZOOM.max, d.zoom), x: clamp(f?.x, 0, 1, d.x), y: clamp(f?.y, 0, 1, d.y) };
}

export const isDefaultFrame = (f: ThumbnailFrame) => Math.abs(f.zoom - 1) < 0.005 && Math.abs(f.x - 0.5) < 0.005 && Math.abs(f.y - 0.5) < 0.005;

/**
 * The picture's place in a W × H frame: scaled to cover it, times `zoom`, then moved so the part at (x, y) shows. In
 * the frame's pixels: left and top (zero or less), width and height.
 */
export function thumbnailBox(f: ThumbnailFrame, W: number, H: number, iw: number, ih: number) {
  const s = Math.max(W / iw, H / ih) * f.zoom;
  const width = iw * s, height = ih * s;
  return { left: -(width - W) * f.x, top: -(height - H) * f.y, width, height };
}

/** FFmpeg filters that frame the picture as thumbnailBox does, into W × H. */
export function thumbnailFilter(f: ThumbnailFrame, W: number, H: number): string {
  const z = f.zoom.toFixed(4);
  return `scale=w='trunc(${W}*${z}/2)*2':h='trunc(${H}*${z}/2)*2':force_original_aspect_ratio=increase,crop=${W}:${H}:x='(iw-${W})*${f.x.toFixed(4)}':y='(ih-${H})*${f.y.toFixed(4)}'`;
}
