import { spawn } from "node:child_process";
import { FFMPEG } from "@/lib/media/ffmpeg";

export type Crop = { w: number; h: number; x: number; y: number };

const cache = new Map<string, Promise<Crop | null>>();

/**
 * The picture inside a b-roll file's borders, black or white (a narrower clip exported padded with bars, as in the BG cut
 * film whose b-roll left gaps at both sides). FFmpeg cropdetect over three moments of a clip (or the photo), the
 * widest box seen kept so a dark scene is not mistaken for a border. Null when there is no border worth removing
 * (under 2 % of a side).
 */
export function blackBorders(file: string, duration: number | null): Promise<Crop | null> {
  const key = `${file}|${duration ?? "photo"}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = detect(file, duration);
    cache.set(key, hit);
  }
  return hit;
}

/**
 * Borders are looked for twice: dark (black bars) and light (a picture on a white or light grey canvas, the gaps the
 * editors saw again after black bars were handled: the light pass runs on the inverted picture, so a white border is
 * black to cropdetect). The one that takes off more is used.
 */
async function detect(file: string, duration: number | null): Promise<Crop | null> {
  const found = (await Promise.all([detectWith(file, duration, "dark"), detectWith(file, duration, "light")])).filter((c): c is Crop => !!c);
  return found.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
}

/** cropdetect settings per border colour: black up to 24 of 255; light from 215 (light grey) to white. */
const PASS = { dark: "cropdetect=limit=24:round=2:reset=0:skip=0", light: "negate,cropdetect=limit=40:round=2:reset=0:skip=0" } as const;

async function detectWith(file: string, duration: number | null, kind: keyof typeof PASS): Promise<Crop | null> {
  const moments = duration && duration > 1 ? [0.2, 0.5, 0.8].map((f) => f * duration) : [0];
  let box: { x1: number; y1: number; x2: number; y2: number } | null = null;
  let size: { w: number; h: number } | null = null;
  for (const t of moments) {
    const found = await cropAt(file, t, !!(duration && duration > 1), PASS[kind]);
    if (!found) continue;
    size = found.size;
    const c = found.crop;
    box = box
      ? { x1: Math.min(box.x1, c.x), y1: Math.min(box.y1, c.y), x2: Math.max(box.x2, c.x + c.w), y2: Math.max(box.y2, c.y + c.h) }
      : { x1: c.x, y1: c.y, x2: c.x + c.w, y2: c.y + c.h };
  }
  if (!box || !size) return null;
  const crop = { x: box.x1, y: box.y1, w: box.x2 - box.x1, h: box.y2 - box.y1 };
  // Only a real border: at least 2 % off a side, and a real picture left (a fifth of the frame each way at least: a
  // portrait picture inside a landscape clip is about a third of its width, as the artery clip's 696 of 1920 px).
  if (crop.w >= size.w * 0.98 && crop.h >= size.h * 0.98) return null;
  if (crop.w < size.w * 0.2 || crop.h < size.h * 0.2) return null;
  return { w: crop.w - (crop.w % 2), h: crop.h - (crop.h % 2), x: crop.x, y: crop.y };
}

/** cropdetect's last box over a second of a clip (or one picture), with the frame's size. skip=0: by default it
 * ignores the first two frames, so a photo (one frame) gave nothing. */
function cropAt(file: string, t: number, clip: boolean, filter: string): Promise<{ crop: Crop; size: { w: number; h: number } } | null> {
  return new Promise((resolve) => {
    const args = ["-hide_banner", "-nostats", ...(clip ? ["-ss", t.toFixed(2), "-t", "1"] : []), "-i", file, "-vf", filter, "-f", "null", "-"];
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-20000)));
    child.on("error", () => resolve(null));
    child.on("close", () => {
      const all = [...log.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)];
      const last = all.at(-1);
      const s = /Stream #0:0[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(log);
      if (!last || !s) return resolve(null);
      resolve({ crop: { w: +last[1], h: +last[2], x: +last[3], y: +last[4] }, size: { w: +s[1], h: +s[2] } });
    });
  });
}
