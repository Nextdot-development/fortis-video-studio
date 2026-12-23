import { fontFor } from "./fonts";
import { lineBreakOf } from "@/lib/plan/line-break";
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
  /**
   * Entry, read frame by frame from both Shorts (25 fps): both lines together, starting just off the right edge, move
   * left at a steady ≈ 82 px a frame and stop dead in place (no easing, no blur); 0.3–0.45 s depending on the width.
   */
  slide: { from: 1080, speed: 2050 },
};

/** Overlay x for a Shorts text panel placed at `left`, coming in at `start` (seconds). */
export const shortTextSlideX = (left: number, start: number) => {
  const S = SHORT_TEXT.slide;
  return `'${left}+max(0,${Math.max(0, S.from - left)}-${S.speed}*(t-${start.toFixed(3)}))'`;
};

/**
 * Long-video subtitles, measured on the Fortis channel's Breast Cancer film (the user's reference, 2026-12-17): one dark box
 * behind the whole page, in the middle of the frame with the same margin left and right, its lines close together and
 * set left inside it. (Before: each line on a strip of its own, from x 148.)
 */
export const LONG_SUBTITLE = {
  size: 36.3,
  pitch: 44.5,
  centerX: 960,
  /** `y1`: the top of every box (one line or two); `y2`: the bottom of a two-line one; `first`: from the box's top to the
   *  first baseline; `last`: from the last to its bottom. */
  box: { y1: 858, y2: 970, first: 46.5, last: 21, opacity: 0.6 },
  padX: 16,
  /** The widest box then leaves 106 px of picture on each side, as in the reference (100 left, 112 right). */
  maxWidth: 1676,
  white: "#FFFFFF",
  keyword: "#2A9962",
};

/** Long-video title card headline (on the title template), measured from the sample. */
export const TITLE_CARD = { size: 109, x: 85, centerY: 528, pitch: 110, maxWidth: 900, maxWidthAlone: 1600, black: "#000000", red: "#FF0000" };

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

/**
 * Title card headline ("Centre OST"), as the editors' reference has it (2026-12-14: "Is Robotic Cancer Surgery just
 * hype?"): Poppins Bold 109 as written (not capitals; "Cancer Surgery" 873 px), left-aligned at x 85 on lines 110 apart, the block of lines
 * centred on y 528 (caps 379–456, last baseline 676), the words black and the title's bold words red (#FF0000). Without
 * bold words: the part after a colon is red ("Breast Cancer Awareness: Risk Factors …"), else the last line.
 * `image` false (no picture for the card): the lines are centred across the whole frame instead.
 */
export function titleCardRaster(text: string, keywords: string[] = [], image = true): Raster {
  const { font } = fontFor("titleCard");
  const T = TITLE_CARD;
  const title = text.trim();
  const maxWidth = image ? T.maxWidth : T.maxWidthAlone;
  let size = T.size;
  let lines = wrap(font, title, size, maxWidth);
  while (lines.length > 3 && size > T.size * 0.6) {
    size *= 0.92;
    lines = wrap(font, title, size, maxWidth);
  }
  const red = titleRedWords(title, keywords, lines);
  const pitch = (T.pitch * size) / T.size;
  const capH = (font.charToGlyph("H").getBoundingBox().y2 / font.unitsPerEm) * size;
  const firstBaseline = T.centerY - ((lines.length - 1) * pitch) / 2 + capH / 2;
  let w = 0;
  return rasterLines(
    font,
    size,
    lines.map((line, i) => {
      const words = line.split(" ");
      const spans: Span[] = words.map((word, j) => ({ text: j < words.length - 1 ? `${word} ` : word, color: red[w + j] ? T.red : T.black }));
      w += words.length;
      return { spans, x: image ? T.x : 960 - advance(font, line, size) / 2, baseline: firstBaseline + i * pitch };
    }),
  );
}

/**
 * The title card's background without its picture frame: the template's mint glow (measured on
 * templates/title-long.mp4: near white #FCFEFD at the upper left, #CFFFE5 at the right edge, #E9FCF2 at the bottom left),
 * with a fine grain like the template's (it also hides banding in the glow).
 */
export function titleBackgroundRaster(): Raster {
  return rasterSvg(
    `<defs><radialGradient id="tb" cx="0.22" cy="0.25" r="0.85" gradientTransform="translate(0.22 0.25) scale(1 1.78) translate(-0.22 -0.25)"><stop offset="0" stop-color="#FCFEFD"/><stop offset="0.55" stop-color="#EEFDF5"/><stop offset="1" stop-color="#CFFFE5"/></radialGradient></defs><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix type="saturate" values="0"/></filter><rect x="0" y="0" width="1920" height="1080" fill="url(#tb)"/><rect x="0" y="0" width="1920" height="1080" filter="url(#grain)" opacity="0.06"/>`,
    { x1: 2, y1: 2, x2: 1918, y2: 1078 },
  );
}

/** Which words of a title are red: its bold words; else those after a colon; else the last line's. */
export function titleRedWords(title: string, keywords: string[], lines: string[]): boolean[] {
  const words = title.split(/\s+/).filter(Boolean);
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}&]+/gu, "");
  const red = words.map(() => false);
  for (const k of keywords) {
    const kw = k.split(/\s+/).map(norm).filter(Boolean);
    if (!kw.length) continue;
    for (let i = 0; i + kw.length <= words.length; i++) if (kw.every((x, j) => norm(words[i + j]) === x)) for (let j = 0; j < kw.length; j++) red[i + j] = true;
  }
  // Every word in bold is the same as none.
  if (red.some(Boolean) && !red.every(Boolean)) return red;
  const colon = words.findIndex((x, i) => i < words.length - 1 && /:$/.test(x));
  if (colon >= 0) return words.map((_, i) => i > colon);
  const last = lines.length > 1 ? lines.at(-1)!.split(" ").length : 0;
  return words.map((_, i) => i >= words.length - last);
}

/** Splits on-screen text the way the editors do: the larger half of the words first, or at a ; near the middle. */
export function splitTwoLines(text: string, breakAt?: number): [string, string] {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return [text.trim(), ""];
  // The editor's chosen word for the second line, else the middle.
  const at = lineBreakOf(words, breakAt);
  return [words.slice(0, at).join(" "), words.slice(at).join(" ")];
}

/** Size the editor chose for one panel, kept to a sensible range. */
export const textScale = (scale: number | undefined) => Math.min(TEXT_SCALE.max, Math.max(TEXT_SCALE.min, scale && Number.isFinite(scale) ? scale : 1));
export const TEXT_SCALE = { min: 0.7, max: 1.5 };

/**
 * Shorts on-screen text, as the editors do it: on two lines the first is white and the second yellow (a third line,
 * for text too long for two, is white too: the last line is the yellow one). On one line, the words bold in the
 * planning document (`keywords`) are yellow and the rest white.
 * `scale`: the editor's size for this panel (1 = house size); the text grows upwards from the same bottom line.
 */
/**
 * How a normal Short's text is coloured (the user's choice in the Text tab, 2026-12-18): "lines", the first line white
 * and the second yellow (as the samples; one line: its bold words yellow); "keywords", all white with the bold words yellow.
 */
export type ShortTextColours = "lines" | "keywords";

/** `breakAt`: the word (counted from 0) the second line starts from, as the editor chose; absent = automatic. */
export function shortTextRaster(text: string, scale = 1, keywords: string[] = [], colours: ShortTextColours = "lines", breakAt?: number): Raster & { size: number; lines: string[]; spans: Span[][] } {
  const { font } = fontFor("shortText");
  const L = SHORT_TEXT;
  const k = textScale(scale);
  const base = L.size * k;
  let lines = splitTwoLines(text, breakAt).filter(Boolean);
  const widest = (size: number) => Math.max(...lines.map((l) => advance(font, l, size)));
  let size = base;
  if (widest(size) > L.maxWidth) size = Math.max(base * L.minScale, (base * L.maxWidth) / widest(base));
  if (widest(size) > L.maxWidth) lines = wrap(font, text, size, L.maxWidth);
  const pitch = (L.baselines[1] - L.baselines[0]) * (size / L.size);
  // The last line always sits on the second baseline; extra lines stack upwards.
  const baseline = (i: number) => L.baselines[1] - pitch * (lines.length - 1 - i);
  const coloured: Span[][] =
    lines.length > 1 && colours === "lines"
      ? lines.map((line, i) => [{ text: line, color: i === lines.length - 1 ? L.colors[1] : L.colors[0] }])
      : keywordLines(lines, keywords, { plain: L.colors[0], keyword: L.colors[1] });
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
  return { ...raster, size, lines, spans: coloured };
}

/** Lines a page may have: two as in the sample, never more (the editors, 2026-12-14). */
export const PAGE_LINES = 2;
export const LONG_SENTENCE_LINES = PAGE_LINES;

/** Words that end in a full stop without ending a sentence. */
const ABBREVIATION = /^(dr|mr|mrs|ms|prof|st|no|vs|etc|e\.g|i\.e|approx|fig|reg)\.$/i;

/** A paragraph's sentences, in order ("Dr. Mahajan", "e.g." and "2.5" do not end one). */
export function sentences(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    cur.push(w);
    if (/[.!?।]["')\]]?$/.test(w) && !ABBREVIATION.test(w)) {
      out.push(cur.join(" "));
      cur = [];
    }
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

/**
 * Splits a paragraph into subtitle pages, never breaking a sentence (the Fortis team: "a sentence should be seen
 * completely on the screen"). Whole sentences share a page while they fit in two lines. A sentence too long for two
 * lines is split at its commas or semicolons (never more than two lines on screen: the editors, 2026-12-14).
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

/** One sentence (or several that fit) as a page; a sentence too long for two lines split at its clauses. */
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
 * One subtitle page: one dark box round all its lines, centred, always ending at the same height (a one-line page is one
 * line shorter). `scale`: the editor's size for this panel; the box grows with the text and keeps its bottom edge.
 */
export function subtitleRaster(lines: string[], keywords: string[], scale = 1): Raster {
  const { font } = fontFor("longText");
  const L = LONG_SUBTITLE;
  const k = textScale(scale);
  const size = L.size * k;
  const coloured = keywordLines(lines, keywords);
  const widths = coloured.map((spans) => spans.reduce((w, sp) => w + advance(font, sp.text, size), 0));
  const width = Math.max(0, ...widths);
  const pad = L.padX * k;
  const pitch = L.pitch * k;
  // The top stays put (the user, 2026-12-18): one line or two, the box starts at the same height and grows downwards.
  const y1 = L.box.y1;
  const y2 = Math.round(y1 + (L.box.first + L.box.last + L.pitch * Math.max(0, lines.length - 1)) * k);
  const left = L.centerX - width / 2;
  const box = { x1: Math.round(left - pad), x2: Math.round(left + width + pad), y1, y2 };
  const text = linesSvg(font, size, lines.map((_, i) => ({ spans: coloured[i], x: left, baseline: y2 - L.box.last * k - (lines.length - 1 - i) * pitch })));
  return rasterSvg(`<rect x="${box.x1}" y="${box.y1}" width="${box.x2 - box.x1}" height="${box.y2 - box.y1}" fill="#000" fill-opacity="${L.box.opacity}"/>${text.content}`, box);
}
