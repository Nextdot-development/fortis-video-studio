import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import type { Format } from "@/lib/render/timeline";
import { STORAGE_DIR } from "@/lib/storage";
import { hospitalName } from "./hospitals";

export const BRAND_DIR = path.resolve(/* turbopackIgnore: true */ process.env.BRAND_DIR ?? path.join(STORAGE_DIR, "brand"));

export type Manifest = {
  hospitals: Record<string, { logo: string; endShort: string; endLong: string }>;
  titleTemplate: { video: string; window: string; box: [number, number, number, number] } | null;
  plateHexagon: { file: string; origin: [number, number] } | null;
  music: { file: string; name: string; duration: number }[];
  /**
   * The background music of every film except the types with their own (bgcutMusic, mythMusic, guardMusic;
   * films use only these). Without it, the shortest track of `music` that covers the film.
   */
  backgroundMusic?: { file: string; name: string; duration: number } | null;
  /** BG cut's own background music (fortis_assests/bgcut_bgmusic.mpeg); BG cut films use it unless a track is chosen. */
  bgcutMusic?: { file: string; name: string; duration: number } | null;
  /**
   * Myth vs Fact's own background music: its sample's track (scripts/import-myth.mjs), used unless a track is chosen.
   * `start`: the second of the track the film opens on (the sample starts 10.14 s in).
   */
  mythMusic?: { file: string; name: string; duration: number; start?: number } | null;
  /** Guard of Honour's own music (scripts/import-guard.mjs); without it the film is silent, never the upbeat house track. */
  guardMusic?: { file: string; name: string; duration: number } | null;
  /** Whoosh played at doctor ↔ b-roll cuts; `peak` is the second it is loudest, placed on the cut. */
  transitionSound?: { file: string; duration: number; peak: number } | null;
  /** Myth vs Fact artwork (scripts/import-myth.mjs). */
  myth?: { background: string; title: string; marksTop: string; marksBottom: string } | null;
  /** Patient testimonial end cards (#VoicesOfRecovery), for the hospitals that have one (scripts/import-testimonial.mjs). */
  testimonialEnd?: Record<string, { short?: string; long?: string }> | null;
};

export async function manifest(): Promise<Manifest> {
  const file = path.join(BRAND_DIR, "manifest.json");
  if (!existsSync(file)) throw new Error("Brand files are missing. Run `npm run brand:import` once.");
  return JSON.parse(await readFile(file, "utf8"));
}

export const brandFile = (rel: string) => path.join(BRAND_DIR, rel);

/**
 * Corner logo boxes: the white box, and the area the logo's ink is fitted into. Every type of Short uses the same one (the
 * user's rule, 2026-12-17; BG cut and the testimonials had boxes of their own from their samples), and so does every type of
 * long video, whatever the hospital: the size of the channel's Kalyan and Mulund films (S.L. Raheja had 512 × 178).
 */
export const LOGO_BOX: Record<Format, { x: number; y: number; w: number; h: number; ink: [number, number, number, number] }> = {
  short: { x: 630, y: 0, w: 450, h: 122, ink: [7, 12, 403, 117] },
  long: { x: 1472, y: 0, w: 448, h: 140, ink: [22, 10, 426, 130] },
};

/** Bounding box of the non-white, non-transparent pixels of an image. */
async function inkBox(file: string): Promise<[number, number, number, number]> {
  const { width, height } = await probe(file);
  const raw: Buffer = await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-v", "error", "-i", file, "-frames:v", "1", "-vf", "format=rgba", "-f", "rawvideo", "-"], { windowsHide: true });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error("Could not read the logo"))));
  });
  let x1 = width, y1 = height, x2 = -1, y2 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (raw[i + 3] > 128 && Math.min(raw[i], raw[i + 1], raw[i + 2]) < 200) {
        if (x < x1) x1 = x;
        if (x > x2) x2 = x;
        if (y < y1) y1 = y;
        if (y > y2) y2 = y;
      }
    }
  }
  if (x2 < 0) return [0, 0, width - 1, height - 1];
  return [x1, y1, x2, y2];
}

/** The white corner box with the hospital logo, as a PNG the size of the box (cached). */
export async function logoBox(hospital: string, format: Format): Promise<{ file: string; x: number; y: number }> {
  const m = await manifest();
  const h = m.hospitals[hospital];
  if (!h?.logo) throw new Error(`${hospitalName(hospital)} has no logo yet: add it on the Brand page.`);
  const box = LOGO_BOX[format];
  const cacheDir = path.join(BRAND_DIR, "cache");
  const out = path.join(cacheDir, `logo-${hospital}-${format}-${box.w}x${box.h}.png`);
  if (!existsSync(out)) {
    await mkdir(cacheDir, { recursive: true });
    const src = brandFile(h.logo);
    const [x1, y1, x2, y2] = await inkBox(src);
    const [ax1, ay1, ax2, ay2] = box.ink;
    const scale = Math.min((ax2 - ax1) / (x2 - x1 + 1), (ay2 - ay1) / (y2 - y1 + 1));
    const w = Math.round((x2 - x1 + 1) * scale);
    const hh = Math.round((y2 - y1 + 1) * scale);
    const left = Math.round(ax1 + (ax2 - ax1 - w) / 2);
    const top = Math.round(ay1 + (ay2 - ay1 - hh) / 2);
    await ffmpeg([
      "-f", "lavfi", "-i", `color=white:s=${box.w}x${box.h}`, "-i", src,
      "-filter_complex", `[1:v]crop=${x2 - x1 + 1}:${y2 - y1 + 1}:${x1}:${y1},scale=${w}:${hh}:flags=lanczos,format=rgba[l];[0:v][l]overlay=${left}:${top}:format=auto,format=rgb24`,
      "-frames:v", "1", out,
    ]);
  }
  return { file: out, x: box.x, y: box.y };
}

export async function endScreen(hospital: string, format: Format): Promise<string> {
  const h = (await manifest()).hospitals[hospital];
  const rel = format === "short" ? h?.endShort : h?.endLong;
  if (!rel) throw new Error(`${hospitalName(hospital)} has no ${format === "short" ? "Shorts" : "long"} end screen yet: add it on the Brand page.`);
  return brandFile(rel);
}

/**
 * The film's music: the one chosen in the Sound tab if it is one the films use (background music, BG cut's, Myth
 * vs Fact's), else the background music. Only without background music (an older brand folder): the shortest track
 * that still covers the film, else the longest.
 */
export async function pickMusic(seconds: number, requested?: string | null) {
  const { music, backgroundMusic, bgcutMusic, mythMusic, guardMusic } = await manifest();
  const allowed = [backgroundMusic, bgcutMusic, mythMusic, guardMusic].filter((t): t is NonNullable<typeof t> => !!t);
  const chosen = requested ? allowed.find((t) => t.file === requested || t.name === requested) : undefined;
  if (chosen) return chosen;
  if (backgroundMusic) return backgroundMusic;
  const sorted = [...music].sort((a, b) => a.duration - b.duration);
  return sorted.find((t) => t.duration >= seconds) ?? sorted.at(-1) ?? null;
}
