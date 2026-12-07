import { fontFor } from "./fonts";
import { advance, glyphRun, linesSvg, rasterLines, rasterSvg, wrap, type Raster, type Span } from "./text";

/** Measured from the samples; see docs/house-style.md. */
export const SHORT_TEXT = {
  // Median of every line measured in both Shorts samples (49–62 px in the stand-in font).
  size: 54,
  minScale: 0.85,
  centerX: 548,
  baselines: [1377.5, 1443],
  maxWidth: 960,
  colors: ["#FFFFFF", "#FBDD03"],
};

export const LONG_SUBTITLE = {
  size: 44.5,
  baselines: [949.5, 1010],
  /** The band the subtitle boxes sit in; each line's box is only as wide as the line plus `padX` either side. */
  box: { x1: 148, x2: 1776, y1: 901, y2: 1034, opacity: 0.6 },
  padX: 14,
  maxWidth: 1604,
  white: "#FFFFFF",
  keyword: "#2A9962",
};

/** Long-video title card headline (on the title template), measured from the sample. */
export const TITLE_CARD = { size: 170, x: 130, centerY: 514, pitch: 139, maxWidth: 840, black: "#111111", red: "#FF0000" };

/**
 * Myth vs Fact subtitles, measured on the sample: white Poppins Medium on a near-black box, centred, two or three
 * words at a time ("involves both": text 367–712, box 355–724 × 1585–1675).
 */
export const CAPTION = { size: 51, centerX: 540, baseline: 1648, box: { top: 1585, bottom: 1675, padX: 12, color: "#0B090C", opacity: 0.94 }, color: "#FFFFFF" };

export function captionRaster(text: string): Raster {
  const { font } = fontFor("mythCaption");
  const C = CAPTION;
  let size = C.size;
  while (advance(font, text, size) > 1000 && size > 34) size -= 1;
  const w = advance(font, text, size);
  const x = C.centerX - w / 2;
  const { content } = linesSvg(font, size, [{ spans: [{ text, color: C.color }], x, baseline: C.baseline }]);
  const bx = x - C.box.padX;
  const bw = w + 2 * C.box.padX;
  return rasterSvg(
    `<rect x="${bx.toFixed(1)}" y="${C.box.top}" width="${bw.toFixed(1)}" height="${C.box.bottom - C.box.top}" fill="${C.box.color}" fill-opacity="${C.box.opacity}"/>${content}`,
    { x1: bx, y1: C.box.top, x2: bx + bw, y2: C.box.bottom },
  );
}

/** Shorts bottom gradient: transparent at y 1110 to 90 % black at the bottom. */
export const SHORT_GRADIENT = { top: 1110, opacity: 0.9 };

export function gradientRaster(width = 1080, height = 1920): Raster {
  const g = SHORT_GRADIENT;
  const content =
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/>` +
    `<stop offset="1" stop-color="#000" stop-opacity="${g.opacity}"/></linearGradient></defs>` +
    `<rect x="0" y="${g.top}" width="${width}" height="${height - g.top}" fill="url(#g)"/>`;
  const r = rasterSvg(content, { x1: 2, y1: g.top + 2, x2: width - 2, y2: height - 2 });
  return r;
}

/** Title card headline: upper case, wrapped to the space left of the image, last line red. */
export function titleCardRaster(text: string): Raster {
  const { font } = fontFor("titleCard");
  const T = TITLE_CARD;
  const caps = text.toUpperCase().trim();
  let size = T.size;
  let lines = wrap(font, caps, size, T.maxWidth);
  while (lines.length > 3 && size > T.size * 0.6) {
    size *= 0.9;
    lines = wrap(font, caps, size, T.maxWidth);
  }
  const pitch = (T.pitch * size) / T.size;
  const capH = (font.charToGlyph("H").getBoundingBox().y2 / font.unitsPerEm) * size;
  const firstBaseline = T.centerY - ((lines.length - 1) * pitch) / 2 + capH / 2;
  return rasterLines(
    font,
    size,
    lines.map((line, i) => ({
      spans: [{ text: line, color: i === lines.length - 1 ? T.red : T.black }],
      x: T.x,
      baseline: firstBaseline + i * pitch,
    })),
  );
}

/** Splits on-screen text the way the editors do: the larger half of the words first, or at a ; near the middle. */
export function splitTwoLines(text: string): [string, string] {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return [text.trim(), ""];
  const mid = Math.ceil(words.length / 2);
  const punct = words.findIndex((w, i) => i < words.length - 1 && /;$/.test(w));
  const at = punct >= 0 && Math.abs(punct + 1 - mid) <= 2 ? punct + 1 : mid;
  return [words.slice(0, at).join(" "), words.slice(at).join(" ")];
}

/** Size the editor chose for one panel, kept to a sensible range. */
export const textScale = (scale: number | undefined) => Math.min(TEXT_SCALE.max, Math.max(TEXT_SCALE.min, scale && Number.isFinite(scale) ? scale : 1));
export const TEXT_SCALE = { min: 0.7, max: 1.5 };

/**
 * Shorts on-screen text: words bold in the planning document (`keywords`) in yellow, the rest in white.
 * `scale`: the editor's size for this panel (1 = house size); the text grows upwards from the same bottom line.
 */
export function shortTextRaster(text: string, scale = 1, keywords: string[] = []): Raster & { size: number; lines: string[] } {
  const { font } = fontFor("shortText");
  const L = SHORT_TEXT;
  const k = textScale(scale);
  const base = L.size * k;
  let lines = splitTwoLines(text).filter(Boolean);
  const widest = (size: number) => Math.max(...lines.map((l) => advance(font, l, size)));
  let size = base;
  if (widest(size) > L.maxWidth) size = Math.max(base * L.minScale, (base * L.maxWidth) / widest(base));
  if (widest(size) > L.maxWidth) lines = wrap(font, text, size, L.maxWidth);
  const pitch = (L.baselines[1] - L.baselines[0]) * (size / L.size);
  // The last line always sits on the second baseline; extra lines stack upwards.
  const baseline = (i: number) => L.baselines[1] - pitch * (lines.length - 1 - i);
  const coloured = keywordLines(lines, keywords, { plain: L.colors[0], keyword: L.colors[1] });
  const raster = rasterLines(
    font,
    size,
    lines.map((line, i) => {
      const b = glyphRun(font, line, 0, 0, size).path.getBoundingBox();
      return {
        spans: coloured[i],
        x: L.centerX - (b.x1 + b.x2) / 2,
        baseline: baseline(i),
      };
    }),
  );
  return { ...raster, size, lines };
}

/** Lines a page may have: two as in the sample, three only for one sentence too long for two. */
export const PAGE_LINES = 2;
export const LONG_SENTENCE_LINES = 3;

/** Words that end in a full stop without ending a sentence. */
const ABBREVIATION = /^(dr|mr|mrs|ms|prof|st|no|vs|etc|e\.g|i\.e|approx|fig|reg)\.$/i;

/** A paragraph's sentences, in order ("Dr. Mahajan", "e.g." and "2.5" do not end one). */
export function sentences(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    cur.push(w);
    if (/[.!?]["')\]]?$/.test(w) && !ABBREVIATION.test(w)) {
      out.push(cur.join(" "));
      cur = [];
    }
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

/**
 * Splits a paragraph into subtitle pages, never breaking a sentence (the Fortis team: "a sentence should be seen
 * completely on the screen"). Whole sentences share a page while they fit in two lines; a sentence too long for two
 * lines gets a page of three. Only a sentence too long even for that is split, at its commas or semicolons.
 */
export function subtitlePages(text: string, scale = 1): string[][] {
  const { font } = fontFor("longText");
  const lines = (s: string) => wrap(font, s, LONG_SUBTITLE.size * textScale(scale), LONG_SUBTITLE.maxWidth);
  const pages: string[][] = [];
  let cur: string | null = null;
  for (const s of sentences(text)) {
    const joined: string = cur ? `${cur} ${s}` : s;
    if (cur && lines(joined).length <= PAGE_LINES) {
      cur = joined;
      continue;
    }
    if (cur) pages.push(...pageOf(cur, lines));
    cur = s;
  }
  if (cur) pages.push(...pageOf(cur, lines));
  return pages;
}

/** One sentence (or several that fit) as a page; a sentence too long for three lines split at its clauses. */
function pageOf(text: string, lines: (s: string) => string[]): string[][] {
  const all = lines(text);
  if (all.length <= LONG_SENTENCE_LINES) return [all];
  const clauses = text.split(/(?<=[,;:])\s+/);
  const pages: string[][] = [];
  let cur: string | null = null;
  for (const c of clauses) {
    const joined: string = cur ? `${cur} ${c}` : c;
    if (cur && lines(joined).length <= PAGE_LINES) {
      cur = joined;
      continue;
    }
    if (cur) pages.push(lines(cur));
    cur = c;
  }
  if (cur) pages.push(lines(cur));
  // A clause still too long: two lines at a time.
  return pages.flatMap((p) => (p.length <= LONG_SENTENCE_LINES ? [p] : Array.from({ length: Math.ceil(p.length / PAGE_LINES) }, (_, i) => p.slice(i * PAGE_LINES, i * PAGE_LINES + PAGE_LINES))));
}

type KeywordColors = { plain: string; keyword: string };
const SUBTITLE_COLORS: KeywordColors = { plain: LONG_SUBTITLE.white, keyword: LONG_SUBTITLE.keyword };

/** Colours keyword phrases (and punctuation stuck to them) within one line. */
export function keywordSpans(line: string, keywords: string[], colors = SUBTITLE_COLORS): Span[] {
  return keywordLines([line], keywords, colors)[0];
}

/**
 * Colours the keywords (bold in the planning document) across wrapped lines: a bold phrase broken over two
 * lines is coloured on both. The lines are matched as if joined by single spaces.
 */
export function keywordLines(lines: string[], keywords: string[], colors = SUBTITLE_COLORS): Span[][] {
  const text = lines.join(" ");
  const marks = new Array<boolean>(text.length).fill(false);
  for (const k of [...keywords].sort((a, b) => b.length - a.length)) {
    if (!k.trim()) continue;
    const pattern = k.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(`(?<![\\w])${pattern}[.,;:!?]?(?![\\w])`, "g");
    for (const m of text.matchAll(re)) marks.fill(true, m.index!, m.index! + m[0].length);
  }
  let at = 0;
  return lines.map((line) => {
    const spans: Span[] = [];
    for (let i = 0; i < line.length; i++) {
      const color = marks[at + i] ? colors.keyword : colors.plain;
      const last = spans.at(-1);
      if (last && last.color === color) last.text += line[i];
      else spans.push({ text: line[i], color });
    }
    at += line.length + 1;
    return spans;
  });
}

/**
 * One subtitle page: the dark box with the text on it, one row per line (1–3), always ending at the sample's bottom
 * edge; a one-line page is one row shorter, a three-line page (one long sentence) one row taller.
 * `scale`: the editor's size for this panel; the box grows with the text and keeps its bottom edge.
 */
export function subtitleRaster(lines: string[], keywords: string[], scale = 1): Raster {
  const { font } = fontFor("longText");
  const L = LONG_SUBTITLE;
  const k = textScale(scale);
  // Everything is measured up from the box's bottom edge, so the bottom stays put at any size.
  const up = (y: number) => Math.round((L.box.y2 - (L.box.y2 - y) * k) * 10) / 10;
  const [b0, b1] = L.baselines.map(up);
  const pitch = b1 - b0;
  const rowH = (L.box.y2 - up(L.box.y1)) / 2;
  // The last line sits on the sample's second baseline; earlier lines stack upwards.
  const baselines = lines.map((_, i) => b1 - (lines.length - 1 - i) * pitch);
  const shift = 0;
  const band = { y1: Math.max(0, Math.round((L.box.y2 - lines.length * rowH) * 10) / 10), y2: L.box.y2 };
  const coloured = keywordLines(lines, keywords);
  const size = L.size * k;
  // Left-aligned as in the sample: each line on its own dark box as wide as the line (plus padding), every box
  // starting at the band's left edge, the boxes stacked in the band.
  const left = L.box.x1;
  const widths = coloured.map((spans) => spans.reduce((w, sp) => w + advance(font, sp.text, size), 0));
  const pad = L.padX * k;
  const row = (band.y2 - band.y1) / lines.length;
  const boxes = widths.map((w, i) => ({ x1: left, x2: Math.round(left + w + 2 * pad), y1: band.y1 + i * row, y2: band.y1 + (i + 1) * row }));
  const rects = boxes
    .map((b) => `<rect x="${b.x1}" y="${b.y1}" width="${b.x2 - b.x1}" height="${b.y2 - b.y1}" fill="#000" fill-opacity="${L.box.opacity}"/>`)
    .join("");
  const text = linesSvg(font, size, lines.map((_, i) => ({ spans: coloured[i], x: left + pad, baseline: baselines[i] + shift })));
  const area = { x1: Math.min(...boxes.map((b) => b.x1)), y1: band.y1, x2: Math.max(...boxes.map((b) => b.x2)), y2: band.y2 };
  return rasterSvg(rects + text.content, area);
}
