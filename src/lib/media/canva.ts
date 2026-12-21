import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { inPageOrder, type CanvaPage } from "@/lib/plan/canva-match";
import { dir } from "@/lib/storage";
import { ffmpeg, ffmpegOutput } from "./ffmpeg";
import { probe } from "./probe";

const VIDEO = /\.(mp4|mov|m4v|webm)$/i;
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;

/**
 * Whether nothing moves in a video: five frames across it compared, inside the picture only. Canva exports a page that is
 * only a picture as a few seconds of that picture; it also puts a clip on a plain page (a portrait clip in a strip of a
 * white 1920 × 1080 page), so the plain part is left out first, else a slow clip (someone asleep) looked still (2026-12-18).
 */
export async function isStill(file: string, duration: number): Promise<boolean> {
  if (!(duration > 0)) return true;
  const W = 320;
  const times = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => Math.max(0, Math.min(duration - 0.05, duration * f)));
  const frames: Buffer[] = [];
  let H = 0;
  for (const t of times) {
    const raw = await ffmpegOutput(["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `scale=${W}:-2,format=gray`, "-f", "rawvideo", "-"]);
    if (raw.length >= W * 2) {
      H = Math.floor(raw.length / W);
      frames.push(raw.subarray(0, W * H));
    }
  }
  if (frames.length < 2) return true;
  const box = pictureBox(frames, W, H);
  const area = (box.x2 - box.x1) * (box.y2 - box.y1);
  for (const f of frames.slice(1)) {
    let changed = 0, sum = 0;
    for (let y = box.y1; y < box.y2; y++)
      for (let x = box.x1; x < box.x2; x++) {
        const d = Math.abs(f[y * W + x] - frames[0][y * W + x]);
        sum += d;
        if (d > 4) changed++;
      }
    // Encoding noise on a still stays under a level or two; a slow camera move or a breathing sleeper does not.
    if (changed / area > 0.005 || sum / area > 0.6) return false;
  }
  return true;
}

/** Where the picture is on the page: what differs from the page's own colour (its edges), in any of the frames. */
function pictureBox(frames: Buffer[], W: number, H: number) {
  const edge: number[] = [];
  for (let x = 0; x < W; x++) edge.push(frames[0][x], frames[0][(H - 1) * W + x]);
  for (let y = 0; y < H; y++) edge.push(frames[0][y * W], frames[0][y * W + W - 1]);
  edge.sort((a, b) => a - b);
  const page = edge[Math.floor(edge.length / 2)];
  let x1 = W, y1 = H, x2 = 0, y2 = 0;
  for (const f of frames)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (Math.abs(f[y * W + x] - page) > 12) {
          if (x < x1) x1 = x;
          if (x >= x2) x2 = x + 1;
          if (y < y1) y1 = y;
          if (y >= y2) y2 = y + 1;
        }
  // Nothing but the page, or a picture to the edges: the whole frame.
  return x2 - x1 < 8 || y2 - y1 < 8 ? { x1: 0, y1: 0, x2: W, y2: H } : { x1, y1, x2, y2 };
}

/**
 * Unpacks a Canva download (a zip of one file per page) into storage/uploads, in page order. A still video page becomes
 * a picture (its middle frame). Files in the zip that are neither video nor picture are skipped.
 */
export async function unpackCanva(zipFile: string): Promise<CanvaPage[]> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await readFile(zipFile)).catch(() => {
    throw new Error("This is not a zip file. In Canva: Share → Download → MP4 video, with “Download pages as separate files” ticked.");
  });
  const entries = inPageOrder(Object.values(zip.files).filter((e) => !e.dir && !/(^|\/)(__MACOSX|\.)/.test(e.name) && (VIDEO.test(e.name) || PICTURE.test(e.name))));
  if (!entries.length) throw new Error("The zip has no videos or pictures in it. Download the design from Canva as MP4 video, pages as separate files.");
  const uploads = await dir("uploads");
  const pages: CanvaPage[] = [];
  for (const [i, e] of entries.entries()) {
    const ext = path.extname(e.name).toLowerCase();
    const upload = `${randomUUID()}${ext}`;
    const file = path.join(uploads, upload);
    await writeFile(file, await e.async("nodebuffer"));
    const page = i + 1;
    if (PICTURE.test(e.name)) {
      pages.push({ page, upload, name: `Canva page ${page}${ext}`, kind: "photo" });
      continue;
    }
    const info = await probe(file).catch(() => null);
    if (!info?.video) {
      await rm(file, { force: true });
      continue;
    }
    if (await isStill(file, info.duration)) {
      const still = `${randomUUID()}.png`;
      await ffmpeg(["-y", "-ss", (info.duration / 2).toFixed(3), "-i", file, "-frames:v", "1", path.join(uploads, still)]);
      await rm(file, { force: true });
      pages.push({ page, upload: still, name: `Canva page ${page}.png`, kind: "photo" });
    } else pages.push({ page, upload, name: `Canva page ${page}${ext}`, kind: "video" });
  }
  return pages;
}
