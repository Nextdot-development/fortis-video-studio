import { spawn } from "node:child_process";
import { DEFAULT_THUMBNAIL_FRAME, thumbnailFilter, type ThumbnailFrame } from "./thumbnail-frame";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { renderAsync } from "@resvg/resvg-js";
import type opentype from "opentype.js";
import { brandFile, manifest } from "@/lib/brand/assets";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { hospitalLine } from "@/lib/brand/hospitals";
import type { Speaker } from "@/lib/plan/types";
import { dir } from "@/lib/storage";
import { fontFor } from "./fonts";
import type { MythCard } from "./myth";
import { rateValue } from "./settings";
import { advance, glyphRun, pathData, rasterSvg, wrap } from "./text";

/**
 * The Myth vs Fact cards, drawn frame by frame (resvg) and made into short clips. Positions, sizes and colours are
 * measured on the sample (1080 × 1920); timings are seconds from the card's start. See docs/house-style.md.
 */
export const MYTH = {
  photo: { cx: 540, cy: 772, r: 227, ring: { cx: 549, cy: 776, r: 231, color: "#5EC6BE" } },
  name: { size: 75, baseline: 1088, color: "#0F6A63", maxWidth: 940 },
  pill: { size: 31, y: 1131, h: 55, padX: 26, rx: 10, fill: "#00746E", text: "#FFFFFF" },
  details: { size: 30, baselines: [1228, 1267], color: "#0B2A25" },
  card: { x: 62, y: 572, w: 950, h: 618, rx: 44, from: "#8ED8CE", to: "#C1E5E0" },
  question: { size: 64, minSize: 44, centerY: 937, pitch: 86 / 64, maxWidth: 870, color: "#0F675A" },
  /** Cut-out question-mark clusters (import-myth.mjs): where they sit and how big, from the sample. */
  marks: { top: { x: 675, y: 375, scale: 1.158 }, bottom: { x: 17, y: 1123, scale: 1.15 } },
} as const;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** A value between measured points [time, value…], straight from one to the next, held before the first and after the last. */
function between<T extends readonly number[]>(points: readonly T[], t: number): number[] {
  if (t <= points[0][0]) return points[0].slice(1);
  const i = points.findIndex((p) => p[0] >= t);
  if (i < 0) return points.at(-1)!.slice(1);
  const [a, b] = [points[i - 1], points[i]];
  const k = (t - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k);
}
const frames = <T extends readonly number[]>(list: readonly T[]) => list.map(([f, ...rest]) => [f / 30, ...rest] as const);

/**
 * The opening's movements, measured on the sample frame by frame (30 fps, 2026-12-15; `between` joins them).
 * The photo's centre height and size: it rises straight up from under the frame and settles (0–0.8 s), holds, jumps
 * up at 2.53 s to 2.8 times its size over the top of the frame, hangs there, then drops out below (3.0–3.2 s).
 */
const PHOTO_PATH = frames([
  [-1, 1830, 1], [0, 1660, 1], [2, 1510, 1], [3, 1385, 1], [4, 1290, 1], [5, 1200, 1], [6.5, 1140, 1], [8, 1080, 1], [9, 1035, 1], [10, 990, 1], [12, 925, 1],
  [14, 897, 1], [16, 850, 1], [18, 820, 1], [21, 797, 1], [24, 778, 1], [28, 772, 1], [76, 772, 1], [77, 680, 1.25], [78, 480, 1.85], [79, 370, 2.2],
  [80, 300, 2.48], [81, 305, 2.66], [82, 312, 2.78], [84, 318, 2.8], [86, 350, 2.8], [87, 400, 2.8], [88, 460, 2.8], [89, 560, 2.8], [90, 680, 2.8],
  [91, 820, 2.8], [92, 1100, 2.8], [93, 1620, 2.8], [94, 2200, 2.8], [95, 3000, 2.8],
] as const);
/** The title's parts come together while out of focus (3.17–3.53 s): the circle from above, the bubble from below. */
const TITLE_PARTS = frames([
  [95, -740, 665, -420, 420], [96, -450, 365, -300, 300], [97, -440, 360, -290, 290], [98, -285, 240, -200, 190], [99, -200, 140, -130, 120], [100, -110, 40, -60, 60],
  [101, -75, 0, -25, 25], [103, -40, 0, 0, 0], [106, 0, 0, 0, 0],
] as const);
/** The sharp title's place off its rest (3.53 s on), and how strong its double image is: the jolt as it lands. */
const TITLE_JOLT = [
  [106, 0, 20, 0], [108, 78, -20, 1], [111, -42, 212, 1], [113, -25, 62, 1], [116, 0, 98, 0], [117, -5, 12, 0], [119, 0, 0, 0],
] as const;

/** How far something smears in one frame: a blur's sigma along its way (a shutter open 1.2 frames, as the sample's). */
const smear = (perFrame: number) => Math.min(130, Math.abs(perFrame) * 0.45);

/** The intro card at `t` (0–3.2 s): the photo's path, the name letter by letter, the details. */
export function introState(t: number) {
  const [y, scale] = between(PHOTO_PATH, t);
  const [y0, s0] = between(PHOTO_PATH, t - 1 / 30);
  return {
    photo: { y, scale, blurX: smear((scale - s0) * 45), blurY: smear(Math.abs(y - y0) + Math.abs(scale - s0) * 150) },
    /** Name letters: the first from 0.97 s, the last from 1.52 s, each fading in over 0.6 s. */
    letter: (k: number, n: number) => clamp01((t - (0.97 + (0.55 * k) / Math.max(1, n - 1))) / 0.6),
    lines: clamp01((t - 1.32) / 0.14),
    pill: clamp01((t - 1.35) / 0.33),
    /** The name and details go as the photo drops over them. */
    text: 1 - clamp01((t - 87 / 30) / 0.1),
  };
}

/** The title at `t` seconds from the film's start: out of focus and coming together, then sharp, with a jolt. */
export function titleState(t: number) {
  const f = t * 30 + 1e-6;
  if (f < 95) return null;
  if (f < 106) {
    const [circle, bubble, myth, fact] = between(TITLE_PARTS, t);
    return { parts: { circle, bubble, myth, fact }, blur: 24 };
  }
  const [, x, y, ghost] = [...TITLE_JOLT].reverse().find((k) => f >= k[0])!;
  return { at: { x, y, ghost } };
}

/**
 * A question card at `u` seconds, from the sample (6.5 s on): it slides in from the right and settles over half a
 * second, the question marks sliding with it (one cluster from each side), and the question fades in letter by letter.
 */
const CARD_IN = frames([[0, 1080], [1, 693], [2, 458], [4, 320], [5, 223], [6, 153], [7, 98], [8, 58], [9, 33], [11, 12], [13, 0]] as const);
const MARKS_IN = frames([[5, 420], [6, 295], [7, 200], [8, 140], [10, 100], [11, 65], [12, 38], [13, 22], [15, 0]] as const);
export function questionState(u: number) {
  const [dx] = between(CARD_IN, u);
  const [before] = between(CARD_IN, u - 1 / 30);
  const [marks] = between(MARKS_IN, u);
  return {
    card: { dx, blur: Math.min(8, smear(dx - before) * 0.2) },
    marks,
    letter: (k: number, n: number) => clamp01((u - (0.4 + Math.min(0.0107, 0.6 / Math.max(1, n - 1)) * k)) / 0.5),
  };
}

/** Each character's outline, placed along the line (for letter-by-letter fades). */
function letters(font: opentype.Font, text: string, x: number, baseline: number, size: number): string[] {
  // Positions from each prefix's width, so kerning matches the whole line.
  const chars = Array.from(text);
  return chars.map((ch, k) => (ch.trim() ? pathData(glyphRun(font, ch, x + advance(font, chars.slice(0, k).join(""), size), baseline, size).path) : ""));
}

/**
 * Blurs `content` (sigma x, y). The filter works over the canvas, in canvas coordinates, from a group with no
 * transform of its own: a region sized from the content's box crashed resvg when the content was scaled up past
 * the frame (the intro's dive into the photo).
 */
const blurred = (id: string, x: number, y: number, content: string) =>
  x > 0.3 || y > 0.3
    ? `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="1080" height="1920"><feGaussianBlur stdDeviation="${f2(Math.max(0.01, x))} ${f2(Math.max(0.01, y))}"/></filter><g filter="url(#${id})">${content}</g>`
    : content;

type Picture = { href: string; x: number; y: number; w: number; h: number };
type Pictures = { background: string; title: string; titleCut: string; titleInk: string; marksTop: Picture; marksBottom: Picture; cardBody: Picture };

async function dataUri(file: string) {
  const ext = path.extname(file).toLowerCase();
  const mime = ext === ".jpg" || ext === ".jpeg" ? "jpeg" : ext === ".webp" ? "webp" : "png";
  return `data:image/${mime};base64,${(await readFile(file)).toString("base64")}`;
}

/** Width and height of a PNG, from its header. */
async function pngSize(file: string) {
  const b = await readFile(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/**
 * The question card's body and soft shadow, drawn once: the shadow's blur cost ≈ 0.1 s a frame. Every frame places
 * this picture (moved while the card slides in) and draws only the letters over it.
 */
function cardBody(): Picture {
  const C = MYTH.card;
  const r = rasterSvg(
    `<defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.from}"/><stop offset="1" stop-color="${C.to}"/></linearGradient>` +
      `<filter id="cs" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="9"/></filter></defs>` +
      `<rect x="${C.x + 4}" y="${C.y + 14}" width="${C.w}" height="${C.h}" rx="${C.rx}" fill="#24524D" fill-opacity="0.6" filter="url(#cs)"/>` +
      `<rect x="${C.x}" y="${C.y}" width="${C.w}" height="${C.h}" rx="${C.rx}" fill="url(#cg)" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2"/>`,
    { x1: C.x - 30, y1: C.y - 30, x2: C.x + C.w + 40, y2: C.y + C.h + 50 },
  );
  return { href: `data:image/png;base64,${r.png.toString("base64")}`, x: r.left, y: r.top, w: r.width, h: r.height };
}

export async function pictures(): Promise<Pictures> {
  const m = (await manifest()).myth;
  if (!m) throw new Error("Myth vs Fact artwork missing. Run `node scripts/import-myth.mjs` once.");
  const mark = async (rel: string, at: { x: number; y: number; scale: number }) => {
    const size = await pngSize(brandFile(rel));
    return { href: await dataUri(brandFile(rel)), x: at.x, y: at.y, w: size.w * at.scale, h: size.h * at.scale };
  };
  const cut = await titleCutout(brandFile(m.title), brandFile(m.background));
  return {
    background: await dataUri(brandFile(m.background)),
    title: await dataUri(brandFile(m.title)),
    titleCut: await dataUri(cut.whole),
    titleInk: await dataUri(cut.ink),
    marksTop: await mark(m.marksTop, MYTH.marks.top),
    marksBottom: await mark(m.marksBottom, MYTH.marks.bottom),
    cardBody: cardBody(),
  };
}

/** SVG of one intro/title frame (`photo`: the circle's picture at that moment) at `t` seconds from the film's start (0 to the opening's length). */
export function openingFrame(t: number, pic: Pictures, photo: string, speaker: Speaker): string {
  const M = MYTH;
  // The background is laid under every frame when the clip is made (cardClip); frames are drawn on transparent.
  const parts: string[] = [];
  if (t < 95 / 30) {
    const s = introState(t);
    const { font: nameFont } = fontFor("mythName");
    const { font: pillFont } = fontFor("mythPill");
    const { font: detFont } = fontFor("mythDetails");
    const text: string[] = [];
    const name = (speaker.name ?? "").trim();
    if (name && s.text > 0) {
      let size: number = M.name.size;
      while (advance(nameFont, name, size) > M.name.maxWidth && size > 48) size -= 2;
      const x = 540 - advance(nameFont, name, size) / 2;
      const glyphs = letters(nameFont, name, x, M.name.baseline, size);
      glyphs.forEach((d, k) => {
        const o = s.letter(k, glyphs.length);
        if (d && o > 0) text.push(`<path d="${d}" fill="${M.name.color}" fill-opacity="${f2(o)}"/>`);
      });
    }
    const designation = speaker.designation?.trim();
    if (designation && s.pill > 0 && s.text > 0) {
      const w = advance(pillFont, designation, M.pill.size);
      const pw = w + 2 * M.pill.padX;
      text.push(
        `<g opacity="${f2(s.pill)}"><rect x="${f2(544 - pw / 2)}" y="${M.pill.y}" width="${f2(pw)}" height="${M.pill.h}" rx="${M.pill.rx}" fill="${M.pill.fill}"/>` +
          `<path d="${pathData(glyphRun(pillFont, designation, 544 - w / 2, M.pill.y + M.pill.h / 2 + M.pill.size * 0.36, M.pill.size).path)}" fill="${M.pill.text}"/></g>`,
      );
    }
    if (s.lines > 0 && s.text > 0) {
      const lines = [speaker.regNo?.trim() ? `Reg. No.: ${speaker.regNo.trim()}` : null, hospitalLine(speaker.organisation)].filter((l): l is string => !!l);
      lines.forEach((l, i) => {
        const w = advance(detFont, l, M.details.size);
        text.push(`<path d="${pathData(glyphRun(detFont, l, 544 - w / 2, M.details.baselines[i], M.details.size).path)}" fill="${M.details.color}" fill-opacity="${f2(s.lines)}"/>`);
      });
    }
    if (text.length) parts.push(s.text < 1 ? `<g opacity="${f2(s.text)}">${text.join("")}</g>` : text.join(""));
    // The photo over the text: only it moves and grows; the page stays still.
    const P = M.photo;
    const ph = s.photo;
    parts.push(
      `<defs><clipPath id="pc"><circle cx="${P.cx}" cy="${P.cy}" r="${P.r}"/></clipPath></defs>`,
      blurred(
        "pb",
        ph.blurX,
        ph.blurY,
        `<g transform="translate(${P.cx} ${f2(ph.y)}) scale(${f2(ph.scale)}) translate(${-P.cx} ${-P.cy})">` +
          `<circle cx="${P.ring.cx}" cy="${P.ring.cy}" r="${P.ring.r}" fill="${P.ring.color}"/>` +
          `<circle cx="${P.cx}" cy="${P.cy}" r="${P.r}" fill="#dfeeea"/>` +
          `<image href="${photo}" x="${P.cx - P.r}" y="${P.cy - P.r}" width="${2 * P.r}" height="${2 * P.r}" preserveAspectRatio="xMidYMin slice" clip-path="url(#pc)"/></g>`,
      ),
    );
  }
  const title = titleState(t);
  if (title?.parts) parts.push(blurred("tb", title.blur, title.blur, `<image href="${pic.background}" width="1080" height="1920"/>${titleParts(title.parts)}`));
  else if (title?.at) {
    const { x, y, ghost } = title.at;
    const art = (href: string, dx: number, dy: number, more = "") => `<image href="${href}" x="${dx}" y="${dy}" width="1080" height="1920"${more}/>`;
    if (!x && !y) parts.push(art(pic.title, 0, 0));
    else if (!ghost) parts.push(art(pic.titleCut, x, y));
    else {
      // The jolt, as the sample's split image: grey copies of the shapes and near-black ones of the words either side,
      // the words themselves on top, once more a little off.
      const shapes = (dx: number, dy: number) =>
        `<g transform="translate(${x + dx} ${y + dy})" fill="#17403C" fill-opacity="0.38"><circle cx="540" cy="780" r="314"/><path d="${BUBBLE}"/></g>`;
      parts.push(
        `<defs><filter id="dk" filterUnits="userSpaceOnUse" x="0" y="0" width="1080" height="1920"><feColorMatrix type="matrix" values="0 0 0 0 0.02  0 0 0 0 0.1  0 0 0 0 0.09  0 0 0 0.85 0"/></filter></defs>`,
        shapes(26, 28),
        shapes(-20, -24),
        art(pic.titleCut, x, y),
        `<g filter="url(#dk)">${art(pic.titleInk, x + 24, y + 24)}${art(pic.titleInk, x - 18, y + 8)}</g>`,
        art(pic.titleInk, x, y),
        art(pic.titleInk, x + 14, y - 14, ` opacity="0.5"`),
      );
    }
  }
  return parts.join("");
}

/** The title's speech bubble, traced from the art. */
const BUBBLE = "M145 925Q145 862 208 858L905 820Q962 818 963 880L966 1180Q967 1245 905 1250L662 1264L550 1338L548 1271L225 1288Q150 1290 147 1225Z";

/** The title's circle, bubble and two words as plain shapes, each off its place: only ever seen out of focus. */
function titleParts(p: { circle: number; bubble: number; myth: number; fact: number }): string {
  const { font } = fontFor("mythQuestion");
  const word = (text: string, dx: number, baseline: number, fill: string) =>
    `<g transform="translate(${f2(540 + dx)} ${baseline}) rotate(-4) skewX(-8)"><path d="${pathData(glyphRun(font, text, -advance(font, text, 235) / 2, 0, 235).path)}" fill="${fill}"/></g>`;
  return (
    `<circle cx="540" cy="${f2(780 + p.circle)}" r="314" fill="#5EC8C0"/>` +
    `<g transform="translate(0 ${f2(p.bubble)})"><path d="${BUBBLE}" fill="#EFFFFE" fill-opacity="0.85"/></g>` +
    word("Myth", p.myth, 805, "#FFFFFF") +
    word("Fact", p.fact, 1195, "#1B6E63")
  );
}

/**
 * The title art without its page (`whole`: what differs from the plain background picture, softly edged) and its words
 * and quote marks alone (`ink`: its near-white and dark green). Made once and kept.
 */
async function titleCutout(title: string, background: string): Promise<{ whole: string; ink: string }> {
  const cache = path.join(await dir("tmp"), "myth-cards");
  await mkdir(cache, { recursive: true });
  const [a, b] = await Promise.all([readFile(title), readFile(background)]);
  const name = path.join(cache, `title3-${createHash("sha1").update(a).update(b).digest("hex").slice(0, 16)}`);
  const out = { whole: `${name}.png`, ink: `${name}-ink.png` };
  if (existsSync(out.whole) && existsSync(out.ink)) return out;
  const W = 1080, H = 1920;
  const raw = `${name}.${process.pid}.raw`;
  const pixels = async (file: string) => {
    await ffmpeg(["-v", "error", "-y", "-i", file, "-vf", `scale=${W}:${H}`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", raw]);
    return readFile(raw);
  };
  const [t, g] = [await pixels(title), await pixels(background)];
  // Compared over 9 × 9 pixels, so the pictures' own grain does not show as specks around the title.
  const R = 4;
  const wide = (p: Buffer) => {
    const out = new Float32Array(W * H * 3);
    const tmp = new Float32Array(W * H * 3);
    for (let c = 0; c < 3; c++) {
      for (let y = 0; y < H; y++)
        for (let x = 0, sum = 0; x < W + R; x++) {
          if (x < W) sum += p[(y * W + x) * 3 + c];
          if (x > 2 * R) sum -= p[(y * W + x - 2 * R - 1) * 3 + c];
          if (x >= R) tmp[(y * W + x - R) * 3 + c] = sum / Math.min(2 * R + 1, x + 1, W - (x - 2 * R));
        }
      for (let x = 0; x < W; x++)
        for (let y = 0, sum = 0; y < H + R; y++) {
          if (y < H) sum += tmp[(y * W + x) * 3 + c];
          if (y > 2 * R) sum -= tmp[((y - 2 * R - 1) * W + x) * 3 + c];
          if (y >= R) out[((y - R) * W + x) * 3 + c] = sum / Math.min(2 * R + 1, y + 1, H - (y - 2 * R));
        }
    }
    return out;
  };
  const [tw, gw] = [wide(t), wide(g)];
  const rgba = Buffer.alloc(W * H * 4);
  const ink = Buffer.alloc(W * H * 4);
  for (let i = 0, j = 0; i < W * H * 3; i += 3, j += 4) {
    // The pictures also differ a little in tone here and there: only where the title is.
    const x = (i / 3) % W, y = Math.floor(i / 3 / W);
    const near = x > 80 && x < 1010 && y > 440 && y < 1400;
    const d = near ? Math.max(Math.abs(tw[i] - gw[i]), Math.abs(tw[i + 1] - gw[i + 1]), Math.abs(tw[i + 2] - gw[i + 2])) : 0;
    rgba[j] = t[i];
    rgba[j + 1] = t[i + 1];
    rgba[j + 2] = t[i + 2];
    rgba[j + 3] = Math.round(255 * clamp01((d - 7) / 7));
    t.copy(ink, j, i, i + 3);
    const low = Math.min(t[i], t[i + 1], t[i + 2]);
    const dark = y > 940 ? clamp01((135 - t[i + 1]) / 25) : 0;
    ink[j + 3] = near && y > 550 && y < 1270 ? Math.round(255 * Math.max(clamp01((low - 228) / 12), dark)) : 0;
  }
  for (const [file, data] of [[out.whole, rgba], [out.ink, ink]] as const) {
    await writeFile(raw, data);
    const part = `${file}.${process.pid}.part.png`;
    await ffmpeg(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-i", raw, "-frames:v", "1", part]);
    await rename(part, file);
  }
  await rm(raw, { force: true });
  return out;
}

/** The question's lines, size and baselines (shrunk to fit three lines). */
export function questionLayout(text: string) {
  const Q = MYTH.question;
  const { font } = fontFor("mythQuestion");
  let size: number = Q.size;
  let lines = wrap(font, text.trim(), size, Q.maxWidth);
  while (lines.length > 3 && size > Q.minSize) {
    size -= 2;
    lines = wrap(font, text.trim(), size, Q.maxWidth);
  }
  const pitch = Q.pitch * size;
  const capH = (font.charToGlyph("H").getBoundingBox().y2 / font.unitsPerEm) * size;
  const first = Q.centerY - ((lines.length - 1) * pitch) / 2 + capH / 2;
  return { font, size, lines: lines.map((l, i) => ({ text: l, x: 537 - advance(font, l, size) / 2, baseline: first + i * pitch })) };
}

export function questionFrame(u: number, pic: Pictures, text: string): string {
  const M = MYTH;
  const s = questionState(u);
  const L = questionLayout(text);
  const glyphs = L.lines.flatMap((l) => letters(L.font, l.text, l.x, l.baseline, L.size));
  const n = glyphs.length;
  let k = 0;
  const letterPaths = glyphs.map((d) => {
    const o = s.letter(k++, n);
    return d && o > 0 ? `<path d="${d}" fill="${M.question.color}" fill-opacity="${f2(o)}"/>` : "";
  });
  const image = (p: Picture) => `<image href="${p.href}" x="${f2(p.x)}" y="${f2(p.y)}" width="${f2(p.w)}" height="${f2(p.h)}"/>`;
  // The background is laid under every frame by cardClip.
  return [
    blurred("cm", s.card.blur, 0, `<g transform="translate(${f2(s.card.dx)} 0)">${image(pic.cardBody)}${letterPaths.join("")}</g>`),
    u < 5 / 30 ? "" : image({ ...pic.marksTop, x: pic.marksTop.x + s.marks }),
    u < 5 / 30 ? "" : image({ ...pic.marksBottom, x: pic.marksBottom.x - s.marks }),
  ].join("");
}

/**
 * Draws every frame of a card and makes it into a clip at the film's frame rate. Identical frames are drawn once
 * (the cards hold still after their opening); clips are kept by their content, so a second render reuses them.
 */
async function cardClip(key: string, length: number, fps: string, background: string, frame: (t: number) => string): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "myth-cards");
  await mkdir(cacheDir, { recursive: true });
  const hash = createHash("sha1").update(`${key}|${length}|${fps}|${CARDS_VERSION}`).digest("hex").slice(0, 16);
  const out = path.join(cacheDir, `${hash}.mp4`);
  if (existsSync(out)) return out;
  const rate = rateValue(fps);
  const count = Math.round(length * rate);
  // Runs of identical frames (the card holding still) are drawn once.
  const runs: { svg: string; frames: number }[] = [];
  for (let i = 0; i < count; i++) {
    const svg = frame(i / rate);
    if (runs.at(-1)?.svg === svg) runs.at(-1)!.frames++;
    else runs.push({ svg, frames: 1 });
  }
  const tmp = path.join(cacheDir, `${hash}.part.mp4`);
  // Frames are drawn on transparent, as raw pixels piped straight into FFmpeg (no PNG files), and laid over the still
  // background there. Drawing the background into every frame and saving PNGs made each frame take ≈ 0.4 s.
  const child = spawn(
    FFMPEG,
    [
      "-v", "error", "-y",
      "-loop", "1", "-framerate", fps, "-i", background,
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", "1080x1920", "-framerate", fps, "-i", "pipe:0",
      "-filter_complex", `[0:v]format=rgba[bg];[bg][1:v]overlay=0:0:shortest=1:alpha=premultiplied:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`,
      "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-r", fps, "-an", tmp,
    ],
    { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] },
  );
  let log = "";
  child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-2000)));
  const closed = new Promise<number | null>((resolve) => child.on("close", resolve));
  child.stdin.on("error", () => {});
  // Several frames are drawn at once on resvg's worker threads; they are written in order.
  const pending: Promise<Buffer>[] = [];
  let next = 0;
  const fill = () => {
    while (pending.length < PARALLEL && next < runs.length) pending.push(drawRaw(runs[next++].svg));
  };
  for (const run of runs) {
    fill();
    const px = await pending.shift()!;
    for (let k = 0; k < run.frames; k++) if (!child.stdin.write(px)) await once(child.stdin, "drain");
  }
  child.stdin.end();
  const code = await closed;
  if (code !== 0) throw new Error(`Could not make a Myth vs Fact card: ${log.trim().split("\n").at(-1) ?? "FFmpeg failed"}`);
  await rename(tmp, out);
  return out;
}

const PARALLEL = Math.max(2, Math.min(8, availableParallelism() - 2));

/** One frame's pixels (colours multiplied by their transparency, as resvg gives them; the overlay is told so). */
async function drawRaw(svg: string): Promise<Buffer> {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${svg}</svg>`;
  return Buffer.from((await renderAsync(doc, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } })).pixels);
}

/** The doctor's photo as a data URI: the uploaded one, else a square from a frame of the recording (`fallback`). */
export async function photoUri(file: string): Promise<string> {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return dataUri(file);
  const b = await readFile(file);
  return `data:image/${ext === ".webp" ? "webp" : "jpeg"};base64,${b.toString("base64")}`;
}

/** Bump when the cards' drawing changes, so clips kept from earlier renders are made again. */
const CARDS_VERSION = 2;

/** One clip per card, in the cards' order. `photo`: the doctor's photo, or one picture a frame (the doctor talking); the last holds. */
export async function mythCardClips(opts: { cards: MythCard[]; speaker: Speaker; photo: string | string[]; fps: string }): Promise<string[]> {
  const pic = await pictures();
  const background = brandFile((await manifest()).myth!.background);
  const rate = rateValue(opts.fps);
  const out: string[] = [];
  for (const c of opts.cards) {
    if (c.kind === "opening") {
      const photos = await Promise.all((Array.isArray(opts.photo) ? opts.photo : [opts.photo]).map(photoUri));
      const hash = createHash("sha1");
      for (const p of photos) hash.update(p);
      const key = `opening|${JSON.stringify(opts.speaker)}|${hash.digest("hex")}`;
      out.push(await cardClip(key, c.length, opts.fps, background, (t) => openingFrame(t, pic, photos[Math.min(photos.length - 1, Math.round(t * rate))], opts.speaker)));
    } else if (c.kind === "question") {
      out.push(await cardClip(`question|${c.text}`, c.length, opts.fps, background, (u) => questionFrame(u, pic, c.text)));
    } else throw new Error("A BG cut poster is made by posterClip.");
  }
  return out;
}

/**
 * BG cut's opening poster: the edit's thumbnail, filling the 9:16 frame (cropped to it, never stretched), held for
 * `length` seconds. Kept by the file's content.
 */
export async function posterClip(image: string, length: number, fps: string, frame: ThumbnailFrame = DEFAULT_THUMBNAIL_FRAME): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "myth-cards");
  await mkdir(cacheDir, { recursive: true });
  const hash = createHash("sha1").update(await readFile(image)).update(`|poster|${length}|${fps}|${JSON.stringify(frame)}`).digest("hex").slice(0, 16);
  const out = path.join(cacheDir, `${hash}.mp4`);
  if (existsSync(out)) return out;
  const tmp = `${out}.part.mp4`;
  await ffmpeg([
    "-loop", "1", "-framerate", fps, "-i", image, "-t", length.toFixed(3),
    "-vf", `${thumbnailFilter(frame, 1080, 1920)},setsar=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-r", fps, "-an", tmp,
  ]);
  await rename(tmp, out);
  return out;
}
