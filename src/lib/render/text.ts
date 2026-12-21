import { Resvg } from "@resvg/resvg-js";
import opentype from "opentype.js";
import { DEVANAGARI } from "@/lib/subtitle-language";
import { shapeDevanagari } from "./devanagari";

export type Span = { text: string; color: string };
export type TextLine = { spans: Span[]; x: number; baseline: number };
export type Raster = { png: Buffer; left: number; top: number; width: number; height: number };

/**
 * Lays out glyphs ourselves: opentype.js's own layout returns NaN for some kerning pairs (e.g. "MO" in
 * Bebas Neue), and one NaN makes the rasteriser drop the rest of the line. Kerning is used when it is a number.
 */
export function glyphRun(font: opentype.Font, text: string, x: number, y: number, size: number): { path: opentype.Path; advance: number } {
  if (DEVANAGARI.test(text)) return mixedRun(font, text, x, y, size);
  const scale = size / font.unitsPerEm;
  // One glyph per character, no substitutions: opentype.js's substitution step can corrupt outlines (NaN).
  const glyphs = Array.from(text).map((ch) => font.charToGlyph(ch));
  const path = new opentype.Path();
  let cx = x;
  glyphs.forEach((g, i) => {
    path.extend(g.getPath(cx, y, size));
    let step = (Number.isFinite(g.advanceWidth) ? g.advanceWidth! : 0) * scale;
    const next = glyphs[i + 1];
    if (next) {
      let k = 0;
      try {
        k = font.getKerningValue(g, next);
      } catch {}
      if (Number.isFinite(k)) step += k * scale;
    }
    cx += step;
  });
  return { path, advance: cx - x };
}

/** Text with Hindi or Marathi in it: those stretches shaped (devanagari.ts) in the font's weight, the rest as usual. */
function mixedRun(font: opentype.Font, text: string, x: number, y: number, size: number): { path: opentype.Path; advance: number } {
  const weight = (font.tables.os2 as { usWeightClass?: number } | undefined)?.usWeightClass ?? 400;
  const path = new opentype.Path();
  let cx = x;
  for (const part of text.split(/([\u0900-\u097F\u200C\u200D]+(?:\s+[\u0900-\u097F\u200C\u200D]+)*)/)) {
    if (!part) continue;
    const run = DEVANAGARI.test(part) ? shapeDevanagari(part, weight, cx, y, size) : glyphRun(font, part, cx, y, size);
    path.extend(run.path);
    cx += run.advance;
  }
  return { path, advance: cx - x };
}

export const advance = (font: opentype.Font, text: string, size: number) => glyphRun(font, text, 0, 0, size).advance;

/** SVG path data. opentype.js's toPathData can print NaN when float noise reaches exponent notation. */
export function pathData(path: opentype.Path): string {
  const n = (v: number) => (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, "") || "0";
  return path.commands
    .map((c) => {
      if (c.type === "M" || c.type === "L") return `${c.type}${n(c.x)} ${n(c.y)}`;
      if (c.type === "Q") return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
      if (c.type === "C") return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
      return "Z";
    })
    .join("");
}

/** Greedy word wrap by measured width. */
export function wrap(font: opentype.Font, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && advance(font, next, size) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws lines of coloured spans as vector glyphs and rasterises the tight area around them. */
export function rasterLines(font: opentype.Font, size: number, lines: TextLine[]): Raster {
  const { content, box } = linesSvg(font, size, lines);
  return rasterSvg(content, box);
}

/** SVG paths for lines of coloured spans, plus their ink box. */
export function linesSvg(font: opentype.Font, size: number, lines: TextLine[]) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const paths: string[] = [];
  for (const line of lines) {
    let x = line.x;
    for (const span of line.spans) {
      if (!span.text) continue;
      const p = glyphRun(font, span.text, x, line.baseline, size).path;
      const b = p.getBoundingBox();
      if (b.x2 > b.x1) {
        x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2);
      }
      paths.push(`<path fill="${span.color}" d="${pathData(p)}"/>`);
      x += advance(font, span.text, size);
    }
  }
  return { content: paths.join(""), box: { x1, y1, x2, y2 } };
}

/** Rasterises SVG content over the given canvas area (rounded out to whole pixels, 2 px margin). */
export function rasterSvg(content: string, b: { x1: number; y1: number; x2: number; y2: number }): Raster {
  const left = Math.floor(b.x1) - 2;
  const top = Math.floor(b.y1) - 2;
  const width = Math.max(1, Math.ceil(b.x2) + 2 - left);
  const height = Math.max(1, Math.ceil(b.y2) + 2 - top);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}">${content}</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } }).render().asPng();
  return { png: Buffer.from(png), left, top, width, height };
}
