import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import type { Format } from "@/lib/render/timeline";
import { STORAGE_DIR } from "@/lib/storage";

export const BRAND_DIR = path.resolve(/* turbopackIgnore: true */ process.env.BRAND_DIR ?? path.join(STORAGE_DIR, "brand"));

export type Manifest = {
  hospitals: Record<string, { logo: string; endShort: string; endLong: string }>;
  titleTemplate: { video: string; window: string; box: [number, number, number, number] } | null;
  plateHexagon: { file: string; origin: [number, number] } | null;
  music: { file: string; name: string; duration: number }[];
  /** Whoosh played at doctor ↔ b-roll cuts; `peak` is the second it is loudest, placed on the cut. */
  transitionSound?: { file: string; duration: number; peak: number } | null;
  /** Myth vs Fact artwork (scripts/import-myth.mjs). */
  myth?: { background: string; title: string; marksTop: string; marksBottom: string } | null;
};

export async function manifest(): Promise<Manifest> {
  const file = path.join(BRAND_DIR, "manifest.json");
  if (!existsSync(file)) throw new Error("Brand files are missing. Run `npm run brand:import` once.");
  return JSON.parse(await readFile(file, "utf8"));
}

export const brandFile = (rel: string) => path.join(BRAND_DIR, rel);

/** Corner logo boxes measured from the samples: white box, and the area the logo's ink is fitted into. */
export const LOGO_BOX: Record<Format, { x: number; y: number; w: number; h: number; ink: [number, number, number, number] }> = {
  short: { x: 630, y: 0, w: 450, h: 122, ink: [7, 12, 403, 117] },
  long: { x: 1408, y: 0, w: 512, h: 178, ink: [26, 9, 496, 165] },
};

type Box = (typeof LOGO_BOX)[Format];
/**
 * Long videos with the wide Fortis | IHH Healthcare logo: the channel's Kalyan and Mulund films show it in a box
 * about 400–455 × 125–140 px; the S.L. Raheja sample's 512 × 178 box looked too big for it.
 */
const LONG_FORTIS_BOX: Box = { x: 1472, y: 0, w: 448, h: 140, ink: [22, 10, 426, 130] };

export function logoBoxFor(hospital: string, format: Format): Box {
  return format === "long" && hospital !== "raheja" ? LONG_FORTIS_BOX : LOGO_BOX[format];
}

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
  if (!h) throw new Error(`No brand files for hospital “${hospital}”.`);
  const box = logoBoxFor(hospital, format);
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
  if (!h) throw new Error(`No end screen for hospital “${hospital}”.`);
  return brandFile(format === "short" ? h.endShort : h.endLong);
}

/** Default music: the shortest track that still covers the film, else the longest. */
export async function pickMusic(seconds: number, requested?: string | null) {
  const { music } = await manifest();
  const chosen = requested ? music.find((t) => t.file === requested || t.name === requested) : undefined;
  if (chosen) return chosen;
  const sorted = [...music].sort((a, b) => a.duration - b.duration);
  return sorted.find((t) => t.duration >= seconds) ?? sorted.at(-1) ?? null;
}
