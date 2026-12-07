import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_DIR } from "@/lib/brand/assets";
import { analyseLoudness } from "@/lib/media/audio";

const CACHE = path.join(BRAND_DIR, "cache", "music-loudness.json");

/** Integrated loudness of a music track in LUFS, measured once and cached by file size and date. */
export async function musicLoudness(file: string, window?: { start: number; duration: number }): Promise<number> {
  const s = await stat(file);
  const key = `${path.basename(file)}:${s.size}:${Math.round(s.mtimeMs)}${window ? `@${window.start.toFixed(1)}+${window.duration.toFixed(1)}` : ""}`;
  const cache: Record<string, number> = existsSync(CACHE) ? JSON.parse(await readFile(CACHE, "utf8")) : {};
  if (cache[key] !== undefined) return cache[key];
  const { loudness } = await analyseLoudness(file, window);
  cache[key] = loudness;
  await mkdir(path.dirname(CACHE), { recursive: true });
  await writeFile(CACHE, JSON.stringify(cache, null, 1));
  return loudness;
}
