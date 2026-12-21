import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_DIR } from "@/lib/brand/assets";
import type { Layer } from "./film";
import { rasterSvg } from "./text";
import type { Format } from "./timeline";

/** Shorts only, on jump cuts (see transitions.ts). The flash spans 0.24 s before the cut to 0.36 s after it (Shorts 2, 17.28–17.80 s). */
export const LEAK = { before: 0.24, after: 0.36 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Look of the flash `t` seconds from the cut (negative = before). */
export function leakState(t: number, frame: number) {
  if (t < 0) {
    const k = clamp01((t + LEAK.before) / LEAK.before);
    return { magenta: 0.18 * k, glow: 0.85 * Math.pow(k, 1.5), glowSide: "left" as const, glowR: 0.4 + 0.6 * k, white: 0.75 * Math.pow(k, 3) };
  }
  if (t < frame) return { magenta: 0, glow: 0, glowSide: "left" as const, glowR: 1, white: 1 };
  if (t < 2 * frame) return { magenta: 0, glow: 0, glowSide: "right" as const, glowR: 0.55, white: 0.5 };
  const u = clamp01((t - 2 * frame) / (LEAK.after - 2 * frame));
  return { magenta: 0, glow: 0.55 * Math.sin(Math.PI * u), glowSide: "right" as const, glowR: 0.55, white: 0 };
}

/**
 * BG cut's own flash as each b-roll leaves (BG cut sample, 27.34–27.58 s at 25 fps): over 0.2 s a purple shade creeps
 * in from the right and an orange glow burns up the left edge while the whole picture lifts towards white; one frame
 * of solid white, then a hard cut to the doctor (no glow after it).
 */
export const BGCUT_LEAK = { before: 0.2, after: 1 / 25 };

/** Look of the BG cut flash `t` seconds from the cut (negative = before). */
export function bgcutLeakState(t: number, frame: number) {
  if (t >= 0) return { purple: 0, orange: 0, warm: 0, white: t < Math.max(frame, BGCUT_LEAK.after) ? 1 : 0 };
  const k = clamp01((t + BGCUT_LEAK.before) / BGCUT_LEAK.before);
  return {
    purple: 0.4 * clamp01(k / 0.4) * (1 - 0.5 * k),
    orange: 0.9 * clamp01((k - 0.15) / 0.5),
    warm: 0.35 * clamp01((k - 0.3) / 0.5),
    white: 0.9 * Math.pow(clamp01((k - 0.45) / 0.55), 1.6),
  };
}

function bgcutLeakSvg(s: ReturnType<typeof bgcutLeakState>, W: number, H: number): string {
  const stops = (list: [number, string, number][]) =>
    list.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a.toFixed(3)}"/>`).join("");
  // Soft tall glows (ellipses twice as tall as wide), centred just off the frame's edges, as in the sample.
  const glow = (id: string, cx: number, cy: number, r: number, list: [number, string, number][]) =>
    `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}" gradientUnits="userSpaceOnUse" ` +
    `gradientTransform="translate(${cx} ${cy}) scale(1 2) translate(${-cx} ${-cy})">${stops(list)}</radialGradient>`;
  return (
    "<defs>" +
    glow("p", 1.1 * W, 0.4 * H, 0.75 * W, [[0, "#4A1F5C", s.purple], [0.6, "#4A1F5C", s.purple * 0.45], [1, "#4A1F5C", 0]]) +
    glow("o", -0.1 * W, 0.6 * H, 0.7 * W, [[0, "#FF7A1F", s.orange], [0.35, "#FF9A4D", s.orange * 0.6], [0.7, "#FFC08A", s.orange * 0.2], [1, "#FFC08A", 0]]) +
    "</defs>" +
    (s.purple > 0 ? `<rect width="${W}" height="${H}" fill="url(#p)"/>` : "") +
    (s.warm > 0 ? `<rect width="${W}" height="${H}" fill="#FFE2C8" fill-opacity="${s.warm.toFixed(3)}"/>` : "") +
    (s.orange > 0 ? `<rect width="${W}" height="${H}" fill="url(#o)"/>` : "") +
    (s.white > 0 ? `<rect width="${W}" height="${H}" fill="#FFFFFF" fill-opacity="${s.white.toFixed(3)}"/>` : "")
  );
}

/** The flashes there are: Shorts' (on jump cuts and cards) and BG cut's (as a b-roll leaves). */
const STYLES = {
  short: { span: LEAK, svg: (t: number, frame: number, W: number, H: number) => leakSvg(leakState(t, frame), W, H) },
  bgcut: { span: BGCUT_LEAK, svg: (t: number, frame: number, W: number, H: number) => bgcutLeakSvg(bgcutLeakState(t, frame), W, H) },
} as const;
export type LeakStyle = keyof typeof STYLES;

function leakSvg(s: ReturnType<typeof leakState>, W: number, H: number): string {
  const cx = s.glowSide === "left" ? 0.15 * W : 0.85 * W;
  const r = s.glowR * H;
  return (
    `<defs><radialGradient id="g" cx="${cx}" cy="${1.05 * H}" r="${r}" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="#FFB27A" stop-opacity="${s.glow.toFixed(3)}"/>` +
    `<stop offset="0.5" stop-color="#F28CA0" stop-opacity="${(s.glow * 0.6).toFixed(3)}"/>` +
    `<stop offset="1" stop-color="#F28CA0" stop-opacity="0"/></radialGradient></defs>` +
    (s.magenta > 0 ? `<rect width="${W}" height="${H}" fill="#8A3D86" fill-opacity="${s.magenta.toFixed(3)}"/>` : "") +
    (s.glow > 0 ? `<rect width="${W}" height="${H}" fill="url(#g)"/>` : "") +
    (s.white > 0 ? `<rect width="${W}" height="${H}" fill="#FFFFFF" fill-opacity="${s.white.toFixed(3)}"/>` : "")
  );
}

/** Frames of one flash for this format and frame rate, rendered once and cached. */
async function leakFrames(format: Format, fps: string, style: LeakStyle): Promise<string> {
  const { span, svg } = STYLES[style];
  const [num, den = "1"] = fps.split("/");
  const rate = Number(num) / Number(den);
  const dir = path.join(BRAND_DIR, "cache", `leak-${style === "short" ? "" : `${style}-`}${format}-${fps.replace("/", "_")}`);
  const W = format === "short" ? 1080 : 1920;
  const H = format === "short" ? 1920 : 1080;
  const count = Math.round((span.before + span.after) * rate);
  if (existsSync(path.join(dir, `${String(count - 1).padStart(5, "0")}.png`))) return dir;
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < count; i++) {
    // Rounded: 6/30 − 0.2 is −5.6e-17, which drew the cut's own frame as the one before it (no white frame).
    const t = Math.round((i / rate - span.before) * 1e6) / 1e6;
    const r = rasterSvg(svg(t, 1 / rate, W, H), { x1: 2, y1: 2, x2: W - 2, y2: H - 2 });
    await writeFile(path.join(dir, `${String(i).padStart(5, "0")}.png`), r.png);
  }
  return dir;
}

export async function leakLayers(format: Format, fps: string, times: number[], style: LeakStyle = "short"): Promise<Layer[]> {
  if (!times.length) return [];
  const dir = await leakFrames(format, fps, style);
  const span = STYLES[style].span;
  const [num, den = "1"] = fps.split("/");
  const rate = Number(num) / Number(den);
  // On the film's frame grid, so each drawn frame shows once (off the grid, frames were doubled and the last dropped).
  const grid = (x: number) => Math.round(x * rate) / rate;
  return times.map((t) => ({
    input: ["-framerate", fps, "-i", path.join(dir, "%05d.png")],
    chain: "format=rgba",
    // Rounded up to the millisecond: FFmpeg truncates the start to whole frames, so a start a hair early (17.266 for
    // 17.2667) put every flash frame one frame early and the white frame at the cut was lost.
    start: Math.max(0, Math.ceil((grid(t) - grid(span.before)) * 1000 - 1e-6) / 1000),
    end: grid(t) + span.after,
  }));
}
