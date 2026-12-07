import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { renderAsync } from "@resvg/resvg-js";
import type opentype from "opentype.js";
import { brandFile, manifest } from "@/lib/brand/assets";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import type { Speaker } from "@/lib/plan/types";
import { dir } from "@/lib/storage";
import { fontFor } from "./fonts";
import { OPENING, type MythCard } from "./myth";
import { rateValue } from "./settings";
import { advance, glyphRun, pathData, rasterSvg, wrap } from "./text";

/**
 * The Myth vs Fact cards, drawn frame by frame (resvg) and made into short clips. Positions, sizes and colours are
 * measured on the sample (1080 × 1920); timings are seconds from the card's start. See docs/house-style.md.
 */
export const MYTH = {
  photo: { cx: 540, cy: 772, r: 227, ring: { cx: 549, cy: 776, r: 231, color: "#5EC6BE" } },
  name: { size: 76, baseline: 1088, color: "#0F6A63", maxWidth: 940 },
  pill: { size: 31, y: 1131, h: 55, padX: 26, rx: 10, fill: "#00746E", text: "#FFFFFF" },
  details: { size: 30, baselines: [1228, 1267], color: "#0B2A25" },
  card: { x: 62, y: 572, w: 950, h: 618, rx: 44, from: "#8ED8CE", to: "#C1E5E0" },
  question: { size: 64, minSize: 44, centerY: 937, pitch: 86 / 64, maxWidth: 870, color: "#0F675A" },
  /** Cut-out question-mark clusters (import-myth.mjs): where they sit and how big, from the sample. */
  marks: { top: { x: 675, y: 375, scale: 1.158 }, bottom: { x: 17, y: 1123, scale: 1.15 } },
} as const;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeIn = (x: number) => Math.pow(clamp01(x), 2);
/** Overshoots a little and settles (the question marks' pop). */
const easeOutBack = (x: number) => {
  const c = 1.9;
  const v = clamp01(x) - 1;
  return 1 + (c + 1) * v * v * v + c * v * v;
};
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** The intro card at `t` (0–3 s): photo swoops in from the bottom left, name fades in letter by letter, details follow, then the camera dives into the photo. */
export function introState(t: number) {
  const p = easeOut(t / 0.5);
  const dive = easeIn((t - 2.45) / 0.55);
  return {
    photo: { x: 240 + 300 * p, y: 1480 - 708 * p, scale: 0.5 + 0.5 * p, blur: 18 * (1 - p), opacity: clamp01(t / 0.12) },
    /** Name letters: each fades in over 0.2 s, the first at 0.85 s, the last at 1.4 s. */
    letter: (k: number, n: number) => clamp01((t - (0.85 + (0.55 * k) / Math.max(1, n - 1))) / 0.2),
    details: clamp01((t - 1.2) / 0.35),
    dive: { scale: 1 + 4 * dive, blur: 22 * dive },
  };
}

/** The title at `u` (0–3.33 s after the intro): zooms in out of a blur, gives a small bounce, then holds. */
export function titleState(u: number) {
  const p = easeOut(u / 0.4);
  const v = clamp01((u - 0.45) / 0.45);
  const wobble = v > 0 && v < 1 ? Math.sin(2 * Math.PI * v) * (1 - v) : 0;
  return { scale: 1.35 - 0.35 * p - 0.05 * wobble, rotate: 2.5 * wobble, blur: 22 * (1 - p), opacity: clamp01(u / 0.15) };
}

/** A question card at `u` seconds: slides in from the right, the marks pop in, the question fades in letter by letter. */
export function questionState(u: number) {
  const p = easeOut(u / 0.38);
  return {
    card: { dx: 1150 * (1 - p), blur: 25 * (1 - p) },
    marksTop: u < 0.2 ? 0 : easeOutBack((u - 0.2) / 0.3),
    marksBottom: u < 0.32 ? 0 : easeOutBack((u - 0.32) / 0.3),
    letter: (k: number, n: number) => clamp01((u - (0.5 + (0.6 * k) / Math.max(1, n - 1))) / 0.22),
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
type Pictures = { background: string; title: string; marksTop: Picture; marksBottom: Picture; cardBody: Picture };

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
  return {
    background: await dataUri(brandFile(m.background)),
    title: await dataUri(brandFile(m.title)),
    marksTop: await mark(m.marksTop, MYTH.marks.top),
    marksBottom: await mark(m.marksBottom, MYTH.marks.bottom),
    cardBody: cardBody(),
  };
}

/** SVG of one intro/title frame at `t` seconds from the film's start (0 to the opening's length). */
export function openingFrame(t: number, pic: Pictures, photo: string, speaker: Speaker): string {
  const M = MYTH;
  // The background is laid under every frame when the clip is made (cardClip); frames are drawn on transparent.
  const parts: string[] = [];
  if (t < OPENING.intro + 0.2) {
    const s = introState(t);
    const { font: nameFont } = fontFor("mythName");
    const { font: pillFont } = fontFor("mythPill");
    const { font: detFont } = fontFor("mythDetails");
    const fade = t > OPENING.intro - 0.15 ? clamp01((OPENING.intro + 0.2 - t) / 0.35) : 1;
    const P = M.photo;
    const ph = s.photo;
    const defs = [`<clipPath id="pc"><circle cx="${P.cx}" cy="${P.cy}" r="${P.r}"/></clipPath>`];
    const photoGroup = blurred(
      "pb",
      ph.blur,
      ph.blur,
      `<g transform="translate(${f2(ph.x)} ${f2(ph.y)}) scale(${f2(ph.scale)}) translate(${-P.cx} ${-P.cy})" opacity="${f2(ph.opacity)}">` +
        `<circle cx="${P.ring.cx}" cy="${P.ring.cy}" r="${P.ring.r}" fill="${P.ring.color}"/>` +
        `<circle cx="${P.cx}" cy="${P.cy}" r="${P.r}" fill="#dfeeea"/>` +
        `<image href="${photo}" x="${P.cx - P.r}" y="${P.cy - P.r}" width="${2 * P.r}" height="${2 * P.r}" preserveAspectRatio="xMidYMin slice" clip-path="url(#pc)"/></g>`,
    );
    const text: string[] = [];
    const name = (speaker.name ?? "").trim();
    if (name) {
      let size: number = M.name.size;
      while (advance(nameFont, name, size) > M.name.maxWidth && size > 48) size -= 2;
      const x = 540 - advance(nameFont, name, size) / 2;
      const glyphs = letters(nameFont, name, x, M.name.baseline, size);
      glyphs.forEach((d, k) => d && text.push(`<path d="${d}" fill="${M.name.color}" fill-opacity="${f2(s.letter(k, glyphs.length))}"/>`));
    }
    if (s.details > 0) {
      const g: string[] = [];
      const designation = speaker.designation?.trim();
      if (designation) {
        const w = advance(pillFont, designation, M.pill.size);
        const pw = w + 2 * M.pill.padX;
        // The pill opens from its centre as it fades in.
        const open = 0.85 + 0.15 * easeOut(s.details);
        g.push(
          `<g transform="translate(544 0) scale(${f2(open)} 1) translate(-544 0)"><rect x="${f2(544 - pw / 2)}" y="${M.pill.y}" width="${f2(pw)}" height="${M.pill.h}" rx="${M.pill.rx}" fill="${M.pill.fill}"/></g>`,
          `<path d="${pathData(glyphRun(pillFont, designation, 544 - w / 2, M.pill.y + M.pill.h / 2 + M.pill.size * 0.36, M.pill.size).path)}" fill="${M.pill.text}"/>`,
        );
      }
      const lines = [speaker.regNo?.trim() ? `Reg. No.: ${speaker.regNo.trim()}` : null, speaker.organisation?.trim() || null].filter((l): l is string => !!l);
      lines.forEach((l, i) => {
        const w = advance(detFont, l, M.details.size);
        g.push(`<path d="${pathData(glyphRun(detFont, l, 544 - w / 2, M.details.baselines[i], M.details.size).path)}" fill="${M.details.color}"/>`);
      });
      text.push(`<g opacity="${f2(easeOut(s.details))}">${g.join("")}</g>`);
    }
    const dive = s.dive.scale > 1.001;
    parts.push(
      `<defs>${defs.join("")}</defs>`,
      blurred(
        "db",
        s.dive.blur,
        s.dive.blur,
        `<g opacity="${f2(fade)}"${dive ? ` transform="translate(${P.cx} ${P.cy}) scale(${f2(s.dive.scale)}) translate(${-P.cx} ${-P.cy})"` : ""}>` +
          (dive ? `<image href="${pic.background}" width="1080" height="1920"/>` : "") +
          photoGroup +
          text.join("") +
          `</g>`,
      ),
    );
  }
  const u = t - (OPENING.intro - 0.05);
  if (u > 0) {
    const s = titleState(u);
    parts.push(
      blurred(
        "tb",
        s.blur,
        s.blur,
        `<g opacity="${f2(s.opacity)}" transform="translate(540 900) rotate(${f2(s.rotate)}) scale(${f2(s.scale)}) translate(-540 -900)"><image href="${pic.title}" width="1080" height="1920"/></g>`,
      ),
    );
  }
  return parts.join("");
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
  const image = (p: Picture) => `<image href="${p.href}" x="${p.x}" y="${p.y}" width="${f2(p.w)}" height="${f2(p.h)}"/>`;
  const mark = (m: Picture, pop: number) => {
    if (pop <= 0.001) return "";
    const cx = m.x + m.w / 2, cy = m.y + m.h / 2;
    return `<g transform="translate(${f2(cx)} ${f2(cy)}) scale(${f2(pop)}) translate(${f2(-cx)} ${f2(-cy)})" opacity="${f2(Math.min(1, pop * 3))}">${image(m)}</g>`;
  };
  // The background is laid under every frame by cardClip.
  return [
    blurred("cm", s.card.blur, 0, `<g transform="translate(${f2(s.card.dx)} 0)">${image(pic.cardBody)}${letterPaths.join("")}</g>`),
    mark(pic.marksTop, s.marksTop),
    mark(pic.marksBottom, s.marksBottom),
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
      "-filter_complex", `[0:v]format=rgba[bg];[bg][1:v]overlay=0:0:shortest=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`,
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
const CARDS_VERSION = 1;

/** One clip per card, in the cards' order. */
export async function mythCardClips(opts: { cards: MythCard[]; speaker: Speaker; photo: string; fps: string }): Promise<string[]> {
  const pic = await pictures();
  const background = brandFile((await manifest()).myth!.background);
  const photo = await photoUri(opts.photo);
  const out: string[] = [];
  for (const c of opts.cards) {
    if (c.kind === "opening") {
      const key = `opening|${JSON.stringify(opts.speaker)}|${createHash("sha1").update(photo).digest("hex")}`;
      out.push(await cardClip(key, c.length, opts.fps, background, (t) => openingFrame(t, pic, photo, opts.speaker)));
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
export async function posterClip(image: string, length: number, fps: string): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "myth-cards");
  await mkdir(cacheDir, { recursive: true });
  const hash = createHash("sha1").update(await readFile(image)).update(`|poster|${length}|${fps}`).digest("hex").slice(0, 16);
  const out = path.join(cacheDir, `${hash}.mp4`);
  if (existsSync(out)) return out;
  const tmp = `${out}.part.mp4`;
  await ffmpeg([
    "-loop", "1", "-framerate", fps, "-i", image, "-t", length.toFixed(3),
    "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-r", fps, "-an", tmp,
  ]);
  await rename(tmp, out);
  return out;
}
