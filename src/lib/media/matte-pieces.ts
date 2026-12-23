import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { dir } from "@/lib/storage";
import { ownedBy } from "./cache-owner";
import { makeMatte, type Matte } from "./matte";

/**
 * BG cut's cut-out kept in pieces of the recording (2026-12-18, the user's request: start it before Render is pressed,
 * and keep it when the edit changes). Each piece is CHUNK seconds of the recording, framed as in the film, and is
 * worked out once: a b-roll's cut-out is then put together from the pieces under it, so moving a b-roll or a cut only
 * works out pieces not seen before. Only a change of framing needs new pieces. The model remembers the frames before,
 * so each piece starts WARM seconds early and those frames are not kept.
 */
export const CHUNK = 10;
const WARM = 1;

export type MatteSource = {
  /** The raw recording. */
  raw: string;
  /** Filter chain framing the recording at the cut-out's size, as the film does. */
  framing: string;
  fps: string;
  /** How far down b-roll shows (matte-edge.ts). */
  rows?: number;
};

const rateOf = (fps: string) => {
  const [n, d] = fps.split("/").map(Number);
  return n / (d || 1);
};
/** Frames in one piece, and where piece `c` starts (in the recording's frames at the film's rate). */
const chunkFrames = (rate: number) => Math.round(CHUNK * rate);

/** One piece's cut-out, worked out now (or taken from the store). */
function cutPiece(src: MatteSource, c: number): Promise<Matte> {
  const rate = rateOf(src.fps);
  const n = chunkFrames(rate);
  const start = (c * n) / rate;
  const from = Math.max(0, start - WARM);
  const skip = Math.round((start - from) * rate);
  return makeMatte({
    owner: src.raw,
    key: `piece|${src.raw}|${src.framing}|${c}|${n}|${src.rows ?? ""}`,
    input: ["-ss", from.toFixed(3), "-t", (start + n / rate - from + 0.2).toFixed(3), "-an", "-i", src.raw],
    chain: `[0:v]${src.framing},setsar=1,fps=${src.fps},format=rgb24[m]`,
    frames: skip + n,
    fps: src.fps,
    rows: src.rows,
    skip,
  });
}

/**
 * Pieces are worked out one at a time (one model, one graphics chip). A render's pieces go before those worked out in
 * the background; a newer background request for the same edit replaces its older ones not yet started.
 */
type Job = { key: string; owner: string | null; run: () => Promise<Matte>; done: ((m: Matte) => void)[]; fail: ((e: unknown) => void)[] };
const queue: Job[] = [];
const running = new Map<string, Promise<Matte>>();
let busy = false;

const pieceKey = (src: MatteSource, c: number) => `${src.raw}|${src.framing}|${src.fps}|${src.rows ?? ""}|${c}`;

function schedule(src: MatteSource, c: number, owner: string | null): Promise<Matte> {
  const key = pieceKey(src, c);
  const now = running.get(key);
  if (now) return now;
  let job = queue.find((j) => j.key === key);
  if (job && owner === null) {
    // Wanted for a render now: to the front.
    queue.splice(queue.indexOf(job), 1);
    job.owner = null;
    queue.unshift(job);
  }
  if (!job) {
    job = { key, owner, run: () => cutPiece(src, c), done: [], fail: [] };
    if (owner === null) queue.splice(queue.findIndex((j) => j.owner !== null) === -1 ? queue.length : queue.findIndex((j) => j.owner !== null), 0, job);
    else queue.push(job);
  }
  const j = job;
  const p = new Promise<Matte>((res, rej) => {
    j.done.push(res);
    j.fail.push(rej);
  });
  void next();
  return p;
}

/** Films being made now: the background pieces wait for them (2026-12-22: they ran on through a render and slowed it). */
let rendering = 0;

/** Runs a render with the background pieces held back; a render's own pieces still go. */
export async function whileRendering<T>(work: () => Promise<T>): Promise<T> {
  rendering++;
  try {
    return await work();
  } finally {
    rendering--;
    void next();
  }
}

async function next(): Promise<void> {
  if (busy) return;
  const i = queue.findIndex((j) => j.owner === null || rendering === 0);
  if (i < 0) return;
  const [job] = queue.splice(i, 1);
  busy = true;
  const p = job.run();
  running.set(job.key, p);
  try {
    const m = await p;
    job.done.forEach((f) => f(m));
  } catch (err) {
    job.fail.forEach((f) => f(err));
  } finally {
    running.delete(job.key);
    busy = false;
    void next();
  }
}

/** The pieces a stretch of the recording (seconds) falls in. */
export function piecesFor(spans: { from: number; to: number }[], fps: string, duration = Infinity): number[] {
  const rate = rateOf(fps);
  const n = chunkFrames(rate);
  const out = new Set<number>();
  for (const s of spans) {
    const to = Math.min(s.to, duration);
    for (let c = Math.floor((s.from * rate) / n); c * n < to * rate; c++) if (c >= 0) out.add(c);
  }
  return [...out];
}

/**
 * Works the pieces out in the background, in the order given, for `owner` (an edit): a newer call for the same owner
 * drops its older pieces not yet started. Resolves when they are done; errors are not thrown.
 */
export async function warmPieces(src: MatteSource, pieces: number[], owner: string): Promise<void> {
  for (let i = queue.length - 1; i >= 0; i--) {
    const j = queue[i];
    if (j.owner !== owner) continue;
    queue.splice(i, 1);
    // Nobody else is waiting on a background piece.
    j.fail.forEach((f) => f(new Error("replaced")));
  }
  await Promise.all(pieces.map((c) => schedule(src, c, owner).catch(() => null)));
}

/**
 * A b-roll's cut-out from the pieces: `parts` are the kept stretches under it, each from `at` (seconds of recording)
 * for `frames` frames, one after another, as the film reads them.
 */
export async function matteFromPieces(src: MatteSource, parts: { at: number; frames: number }[]): Promise<Matte> {
  const rate = rateOf(src.fps);
  const n = chunkFrames(rate);
  const total = parts.reduce((a, p) => a + p.frames, 0);
  const cacheDir = path.join(await dir("tmp"), "mattes");
  await mkdir(cacheDir, { recursive: true });
  const name = createHash("sha1").update(`joined|${pieceKey(src, -1)}|${JSON.stringify(parts)}|v1`).digest("hex").slice(0, 20);
  const alpha = path.join(cacheDir, `${name}.mkv`);
  const fg = path.join(cacheDir, `${name}-fg.mp4`);
  if (existsSync(alpha) && existsSync(fg)) {
    await ownedBy(alpha, src.raw);
    return { alpha, fg };
  }

  // Each part as runs of frames inside one piece.
  const runs: { c: number; from: number; to: number }[] = [];
  for (const p of parts) {
    let g = Math.round(p.at * rate);
    const end = g + p.frames;
    while (g < end) {
      const c = Math.floor(g / n);
      const to = Math.min(end, (c + 1) * n);
      runs.push({ c, from: g - c * n, to: to - c * n });
      g = to;
    }
  }
  const pieces = new Map<number, Matte>();
  await Promise.all([...new Set(runs.map((r) => r.c))].map(async (c) => pieces.set(c, await schedule(src, c, null))));

  const join = async (file: (m: Matte) => string, out: string, codec: string[]) => {
    const input = runs.flatMap((r) => ["-i", file(pieces.get(r.c)!)]);
    const graph =
      runs.map((r, k) => `[${k}:v]trim=start_frame=${r.from}:end_frame=${r.to},setpts=PTS-STARTPTS[r${k}]`).join(";") +
      `;${runs.map((_, k) => `[r${k}]`).join("")}concat=n=${runs.length}:v=1:a=0,tpad=stop_mode=clone:stop=${total},trim=end_frame=${total},setpts=PTS-STARTPTS[o]`;
    const tmp = out.replace(/(\.\w+)$/, ".part$1");
    try {
      await ffmpeg([...input, "-filter_complex", graph, "-map", "[o]", "-r", src.fps, ...codec, tmp]);
      await rename(tmp, out);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  };
  await join((m) => m.alpha, alpha, ["-pix_fmt", "gray", "-c:v", "ffv1"]);
  await ownedBy(alpha, src.raw);
  await join((m) => m.fg, fg, ["-pix_fmt", "yuv444p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]);
  return { alpha, fg };
}
