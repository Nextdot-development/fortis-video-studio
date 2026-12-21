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

/**
 * Myth vs Fact music against the voice (dB), measured on its sample (2026-12-16) by taking the sample's own track out
 * of its sound: voice −16.4 LUFS; music −13.2 on the opening, −36.4 under the questions and the doctor (a steady
 * −26.5 dB on the track from the first card to the last word), −14.4 on the end screen. The level drops over 0.35 s as
 * the first question card comes in and rises over 0.75 s from the cut to the end screen.
 */
export const MYTH_MUSIC = { opening: 3.2, bed: -20, end: 2, max: -11, down: 0.35, up: 0.75 };

/** The music's level over a Myth vs Fact film, as an FFmpeg volume expression. */
export async function mythMusicLevels(o: {
  file: string;
  /** The track's length; it plays from its second `from`, over and over if the film is longer. */
  length: number;
  from: number;
  /** When the opening ends, when the end screen starts, and the film's length. */
  opening: number;
  speechEnd: number;
  total: number;
  /** The voice's loudness (LUFS) and the editor's change to the music (dB). */
  speech: number;
  adjust: number;
}): Promise<string> {
  const M = MYTH_MUSIC;
  const whole = await musicLoudness(o.file);
  // The loudness of the part that really plays there (tracks get louder and quieter).
  const part = async (start: number, seconds: number) => {
    if (!(o.length > 0)) return whole;
    const at = (o.from + start) % o.length;
    const duration = Math.min(seconds, o.length - at);
    if (duration < 1) return whole;
    const l = await musicLoudness(o.file, { start: at, duration });
    return l > -60 ? l : whole;
  };
  const gain = (target: number, is: number) => Math.pow(10, (target + o.adjust - is) / 20);
  const bed = gain(o.speech + M.bed, whole);
  const opening = gain(Math.min(o.speech + M.opening, M.max), await part(0, Math.max(1, o.opening)));
  const end = gain(Math.min(o.speech + M.end, M.max), await part(o.speechEnd, Math.max(1, o.total - o.speechEnd)));
  const n = (v: number) => v.toFixed(5);
  const t = (v: number) => v.toFixed(3);
  // Even steps in dB, as the sample's fades are.
  const slide = (a: number, b: number, at: number, d: number) => `${n(a)}*pow(${(b / a).toFixed(6)},min((t-${t(at)})/${d},1))`;
  const rest = `if(lt(t,${t(o.speechEnd)}),${n(bed)},${slide(bed, end, o.speechEnd, M.up)})`;
  return o.opening > 0 ? `if(lt(t,${t(o.opening)}),${n(opening)},if(lt(t,${t(o.opening + M.down)}),${slide(opening, bed, o.opening, M.down)},${rest}))` : rest;
}
