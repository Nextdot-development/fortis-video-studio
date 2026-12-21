import { fontFor } from "./fonts";
import { advance, linesSvg, rasterSvg, wrap, type Raster } from "./text";

/**
 * A tribute line as its sample shows it: light Poppins on a solid black box with round corners, its bottom edge always in
 * the same place, one or two lines set left in the box, the box in the middle of the frame.
 */
export const GUARD_TEXT = { size: 50, pitch: 60, color: "#E6E3E4", maxWidth: 1720, box: { bottom: 966, padX: 30, above: 23, below: 22, radius: 38 }, ascent: 40 } as const;

export function guardLineRaster(text: string): Raster {
  const T = GUARD_TEXT;
  const { font } = fontFor("guardText");
  // Never more than two lines: a long one is set smaller.
  let size: number = T.size;
  let lines = wrap(font, text, size, T.maxWidth);
  while (lines.length > 2 && size > 30) lines = wrap(font, text, (size -= 2), T.maxWidth);
  lines = lines.slice(0, 2);
  const k = size / T.size;
  const w = Math.max(...lines.map((l) => advance(font, l, size)));
  const pitch = T.pitch * k;
  const h = T.box.above + T.box.below + T.pitch * k * lines.length;
  const box = { x1: Math.round(960 - w / 2 - T.box.padX), x2: Math.round(960 + w / 2 + T.box.padX), y1: Math.round(T.box.bottom - h), y2: T.box.bottom };
  const { content } = linesSvg(
    font,
    size,
    lines.map((l, i) => ({ spans: [{ text: l, color: T.color }], x: 960 - w / 2, baseline: box.y1 + T.box.above + pitch * i + T.ascent * k + 5 * k })),
  );
  const r = Math.min(T.box.radius, (box.y2 - box.y1) / 2);
  return rasterSvg(`<rect x="${box.x1}" y="${box.y1}" width="${box.x2 - box.x1}" height="${box.y2 - box.y1}" rx="${r}" fill="#000000"/>${content}`, box);
}
