import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Word } from "@/lib/media/transcribe";
import type { Speaker } from "@/lib/plan/types";
import type { Layer } from "./film";
import { fontFor } from "./fonts";
import { rateValue } from "./settings";
import { advance, glyphRun, pathData, rasterSvg, type Raster } from "./text";
import type { Segment } from "./timeline";

/**
 * BG cut (from public/brand/BgCutSample.mp4, Fortis Hospital Mulund, 48 s, 25 fps): the doctor cut out of the room;
 * b-roll pictures fill the top of the frame behind the doctor and fade into the room; word-by-word captions in Times
 * New Roman; a green-ended name strip; the designed poster first. Its fonts and look are its own: nothing here is
 * shared with the other templates. See docs/house-style.md, "BG cut".
 */
export const BGCUT = {
  /** The opening poster (the edit's thumbnail) holds this long; the sample's is 4.9 s. */
  poster: 4.9,
  /** B-roll: covers the frame from the top down to `bottom`, solid to `solid`, then fading into the room. */
  broll: { bottom: 1060, solid: 700, slideIn: 0.3 },
  caption: {
    baseline: 1172,
    maxWidth: 980,
    /** The phrase's key word: Times New Roman Bold, large, yellow. */
    hero: { size: 122, color: "#F3EF72", tracking: -0.035 },
    /** The other words: Times New Roman, small, white. */
    word: { size: 46, color: "#FFFFFF", tracking: -0.03 },
    gap: 0.22,
  },
  strip: {
    x1: 145, x2: 940, top: 1520, mid: 1578, bottom: 1640,
    nameColor: "#22A65A", detailColor: "#1B1B1B", detailBar: "#E4E4E4", green: "#21A857", fold: "#147A3B",
    name: { size: 50, baseline: 1566 },
    details: { size: 23, baselines: [1605, 1631] },
    /** Opens from the middle (the green ends appear, then move out), closes the same way back. */
    open: 0.9,
    close: 0.7,
  },
  /** Small Fortis logo in a white box, top right, hidden while b-roll or the poster fills the top. */
  logo: { x: 816, y: 0, w: 264, h: 116, r: 18, pad: 14 },
} as const;

/** A caption phrase: its words (film seconds) and which one is the key word. */
export type CaptionPhrase = { words: { text: string; start: number }[]; hero: number; end: number };

const STOP = new Set([
  "a", "an", "the", "is", "are", "was", "be", "of", "to", "in", "on", "for", "and", "or", "it", "its", "that", "this", "these", "those", "do", "does",
  "can", "you", "your", "i", "we", "so", "just", "with", "at", "by", "as", "if", "then", "there", "their", "they", "he", "she", "his", "her", "will",
  "would", "should", "have", "has", "had", "also", "but", "very", "what", "which", "who", "when", "how", "from", "into", "about", "like",
  "it's", "that's", "there's", "i'm", "you're", "we're", "they're", "let's", "on", "up", "out", "my", "our", "me",
]);
const NEGATION = /^(not|no|never|none|nothing)$/i;
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9%']/g, "");

/** The phrase's key word: a "not" when there is one ("That is NOT true."), else its longest word that carries meaning. */
export function heroWord(words: string[]): number {
  const neg = words.findIndex((w) => NEGATION.test(bare(w)));
  if (neg >= 0) return neg;
  let best = 0, score = -1;
  words.forEach((w, i) => {
    const b = bare(w);
    const s = STOP.has(b) ? b.length / 10 : b.length;
    if (s > score) [best, score] = [i, s];
  });
  return best;
}

/**
 * Captions as the sample shows them: one to three words at a time, each word appearing as it is said, the key word
 * large. A new phrase after a full stop or comma, a pause, or when the line would be too wide. `out` maps raw seconds
 * to the film; phrases never run across `breaks` (cuts to b-roll do not break them).
 */
export function captionPhrases(words: Word[], segments: Segment[], out: (raw: number) => number, breaks: number[] = []): CaptionPhrase[] {
  const C = BGCUT.caption;
  const kept = words.filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  const phrases: CaptionPhrase[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const texts = cur.map((w) => w.text);
    phrases.push({ words: cur.map((w) => ({ text: w.text, start: round(out(w.start)) })), hero: heroWord(texts), end: round(out(cur.at(-1)!.end)) });
    cur = [];
  };
  for (const w of kept) {
    const prev = cur.at(-1);
    if (prev) {
      const texts = [...cur, w].map((x) => x.text);
      const wide = phraseWidth(texts, heroWord(texts)) > C.maxWidth;
      const crosses = breaks.some((b) => out(prev.end) <= b + 0.001 && out(w.start) >= b - 0.001);
      if (cur.length >= 3 || /[.,?!;:]$/.test(prev.text) || out(w.start) - out(prev.end) > 0.5 || wide || crosses) flush();
    }
    cur.push(w);
  }
  flush();
  // Each phrase stays until the next one starts (at most 0.6 s after its last word).
  phrases.forEach((p, i) => {
    const next = phrases[i + 1];
    p.end = round(Math.min(p.end + 0.6, next ? next.words[0].start : Infinity, ...breaks.filter((b) => b > p.words[0].start + 0.01)));
  });
  return phrases;
}

const sizeOf = (hero: boolean) => (hero ? BGCUT.caption.hero : BGCUT.caption.word);
const fontOf = (hero: boolean) => fontFor(hero ? "bgCutWord" : "bgCutText").font;

/** Width of one word with the sample's tight letter spacing. */
function wordWidth(text: string, hero: boolean): number {
  const s = sizeOf(hero);
  return advance(fontOf(hero), text, s.size) + s.tracking * s.size * Math.max(0, Array.from(text).length - 1);
}

export function phraseWidth(texts: string[], hero: number): number {
  const gap = BGCUT.caption.gap * BGCUT.caption.word.size;
  return texts.reduce((w, t, i) => w + wordWidth(t, i === hero), 0) + gap * Math.max(0, texts.length - 1);
}

/** One word as outlines, letter by letter with the tight spacing. */
function wordPath(text: string, hero: boolean, x: number, baseline: number): string {
  const s = sizeOf(hero);
  const font = fontOf(hero);
  let at = x;
  const parts: string[] = [];
  for (const ch of Array.from(text)) {
    if (ch.trim()) parts.push(pathData(glyphRun(font, ch, at, baseline, s.size).path));
    at += advance(font, ch, s.size) + s.tracking * s.size;
  }
  return parts.join("");
}

/**
 * The phrase with its first `shown` words, centred as the whole phrase will be (words never move as more appear).
 * A soft dark shadow keeps the white words readable over the white coat.
 */
export function phraseRaster(texts: string[], hero: number, shown: number): Raster {
  const C = BGCUT.caption;
  const gap = C.gap * C.word.size;
  let x = 540 - phraseWidth(texts, hero) / 2;
  const paths: string[] = [];
  texts.forEach((t, i) => {
    if (i < shown) paths.push(`<path d="${wordPath(t, i === hero, x, C.baseline)}" fill="${sizeOf(i === hero).color}"/>`);
    x += wordWidth(t, i === hero) + gap;
  });
  const top = C.baseline - C.hero.size * 0.85;
  return rasterSvg(
    `<defs><filter id="sh" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#000" flood-opacity="0.55"/></filter></defs><g filter="url(#sh)">${paths.join("")}</g>`,
    { x1: 30, y1: top - 10, x2: 1050, y2: C.baseline + C.hero.size * 0.3 + 14 },
  );
}

/** The name strip's look at `t` seconds of a strip shown for `length` seconds. */
export function stripState(t: number, length: number) {
  const S = BGCUT.strip;
  const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  // Opening (sample, 14.2 s): the green ends grow at the middle (first third), then travel out to the bar's ends.
  // Closing (sample, 19.8 s): the ends travel back in, then shrink away.
  const growFor = S.open / 3, closeIn = S.close * (5 / 7);
  const end = length - S.close;
  const grow = Math.min(ease(t / growFor), t > length - (S.close - closeIn) ? 1 - ease((t - (length - (S.close - closeIn))) / (S.close - closeIn)) : 1);
  const spread = Math.min(ease((t - growFor) / (S.open - growFor)), t > end ? 1 - ease((t - end) / closeIn) : 1);
  return { grow: round(grow), spread: round(spread) };
}

function stripSvg(t: number, length: number, speaker: Speaker): string {
  const S = BGCUT.strip;
  const { grow, spread } = stripState(t, length);
  if (grow <= 0.001) return "";
  const cx = (S.x1 + S.x2) / 2;
  const half = 20 + ((S.x2 - S.x1) / 2 - 20) * spread;
  const L = cx - half, R = cx + half;
  const h = (S.bottom - S.top) * grow;
  const top = S.top + (S.bottom - S.top - h) / 2;
  const bottom = top + h;
  const midY = (top + bottom) / 2;
  const nameFont = fontFor("bgCutName").font;
  const detFont = fontFor("bgCutDetails").font;
  const name = (speaker.name ?? "").trim();
  const lines = [speaker.designation, speaker.organisation].map((l) => l?.trim()).filter((l): l is string => !!l);
  const text: string[] = [];
  if (name) {
    let size: number = S.name.size;
    while (advance(nameFont, name, size) > S.x2 - S.x1 - 40 && size > 30) size -= 1;
    text.push(`<path d="${pathData(glyphRun(nameFont, name, cx - advance(nameFont, name, size) / 2, S.name.baseline, size).path)}" fill="${S.nameColor}"/>`);
  }
  lines.slice(0, 2).forEach((l, i) => {
    let size: number = S.details.size;
    while (advance(detFont, l, size) > S.x2 - S.x1 - 40 && size > 16) size -= 1;
    text.push(`<path d="${pathData(glyphRun(detFont, l, cx - advance(detFont, l, size) / 2, S.details.baselines[i], size).path)}" fill="${S.detailColor}"/>`);
  });
  // Ribbon ends: a "<" on the left and a ">" on the right, each with a darker fold where it meets the bar.
  const end = (x: number, dir: -1 | 1) =>
    `<polygon points="${[[x, top], [x + dir * 26, top], [x + dir * 52, midY], [x + dir * 26, bottom], [x, bottom]].map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${S.green}"/>` +
    `<polygon points="${[[x, top], [x - dir * 10, top + h * 0.08], [x, top + h * 0.16]].map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${S.fold}"/>`;
  return (
    `<defs><clipPath id="bar"><rect x="${L.toFixed(1)}" y="${top.toFixed(1)}" width="${(R - L).toFixed(1)}" height="${h.toFixed(1)}"/></clipPath></defs>` +
    `<g clip-path="url(#bar)"><rect x="${S.x1}" y="${S.top}" width="${S.x2 - S.x1}" height="${S.mid - S.top}" fill="#FFFFFF"/>` +
    `<rect x="${S.x1}" y="${S.mid}" width="${S.x2 - S.x1}" height="${S.bottom - S.mid}" fill="${S.detailBar}"/>${text.join("")}</g>` +
    end(L, -1) +
    end(R, 1)
  );
}

/** The name strip as a film layer: a PNG sequence over the strip's area, drawn once per distinct frame. */
export async function stripLayer(opts: { speaker: Speaker; start: number; end: number; fps: string; dir: string }): Promise<Layer> {
  const S = BGCUT.strip;
  const rate = rateValue(opts.fps);
  const length = opts.end - opts.start;
  const frames = Math.ceil(length * rate);
  const area = { x1: S.x1 - 70, y1: S.top - 4, x2: S.x2 + 70, y2: S.bottom + 4 };
  await mkdir(opts.dir, { recursive: true });
  const drawn = new Map<string, Buffer>();
  let left = 0, top = 0;
  for (let i = 0; i < frames; i++) {
    const svg = stripSvg(i / rate, length, opts.speaker);
    let png = drawn.get(svg);
    if (!png) {
      const r = rasterSvg(svg, area);
      png = r.png;
      left = r.left;
      top = r.top;
      drawn.set(svg, png);
    }
    await writeFile(path.join(opts.dir, `${String(i).padStart(5, "0")}.png`), png);
  }
  return { input: ["-framerate", opts.fps, "-i", path.join(opts.dir, "%05d.png")], chain: "format=rgba", x: String(left), y: String(top), start: opts.start, end: opts.end };
}

/** The b-roll's mask: white (shown) from the top to `solid`, fading to black (the room) at `bottom`. */
export function brollFadeRaster(): Raster {
  const B = BGCUT.broll;
  return rasterSvg(
    `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="${B.bottom}" gradientUnits="userSpaceOnUse">` +
      `<stop offset="${(B.solid / B.bottom).toFixed(3)}" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs>` +
      `<rect width="1080" height="${B.bottom}" fill="url(#f)"/>`,
    { x1: 2, y1: 2, x2: 1078, y2: B.bottom - 2 },
  );
}

/** BG cut's corner logo: the hospital's logo in a small white box at the top right, its lower-left corner rounded. */
export async function bgcutLogo(hospital: string, workDir: string): Promise<{ file: string; x: number; y: number }> {
  const { brandFile, manifest } = await import("@/lib/brand/assets");
  const { readFile } = await import("node:fs/promises");
  const L = BGCUT.logo;
  const rel = (await manifest()).hospitals[hospital]?.logo;
  if (!rel) throw new Error(`No logo for ${hospital}. Run \`npm run brand:import\`.`);
  const ext = path.extname(rel).toLowerCase();
  const href = `data:image/${ext === ".png" ? "png" : "jpeg"};base64,${(await readFile(brandFile(rel))).toString("base64")}`;
  const { x, y, w, h, r, pad } = L;
  const box = `M${x},${y} H${x + w} V${y + h} H${x + r} Q${x},${y + h} ${x},${y + h - r} Z`;
  const raster = rasterSvg(
    `<path d="${box}" fill="#FFFFFF"/><image href="${href}" x="${x + pad}" y="${y + pad / 2}" width="${w - 2 * pad}" height="${h - pad}" preserveAspectRatio="xMidYMid meet"/>`,
    { x1: x + 2, y1: y + 2, x2: x + w - 2, y2: y + h - 2 },
  );
  await mkdir(workDir, { recursive: true });
  const file = path.join(workDir, "bgcut-logo.png");
  await writeFile(file, raster.png);
  return { file, x: raster.left, y: raster.top };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
