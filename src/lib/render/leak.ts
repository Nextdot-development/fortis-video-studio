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
async function leakFrames(format: Format, fps: string): Promise<string> {
  const [num, den = "1"] = fps.split("/");
  const rate = Number(num) / Number(den);
  const dir = path.join(BRAND_DIR, "cache", `leak-${format}-${fps.replace("/", "_")}`);
  const W = format === "short" ? 1080 : 1920;
  const H = format === "short" ? 1920 : 1080;
  const count = Math.round((LEAK.before + LEAK.after) * rate);
  if (existsSync(path.join(dir, `${String(count - 1).padStart(5, "0")}.png`))) return dir;
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < count; i++) {
    const t = i / rate - LEAK.before;
    const r = rasterSvg(leakSvg(leakState(t, 1 / rate), W, H), { x1: 2, y1: 2, x2: W - 2, y2: H - 2 });
    await writeFile(path.join(dir, `${String(i).padStart(5, "0")}.png`), r.png);
  }
  return dir;
}

export async function leakLayers(format: Format, fps: string, times: number[]): Promise<Layer[]> {
  if (!times.length) return [];
  const dir = await leakFrames(format, fps);
  return times.map((t) => ({
    input: ["-framerate", fps, "-i", path.join(dir, "%05d.png")],
    chain: "format=rgba",
    start: Math.max(0, t - LEAK.before),
    end: t + LEAK.after,
  }));
}
