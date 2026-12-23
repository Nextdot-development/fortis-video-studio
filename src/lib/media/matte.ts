import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { FFMPEG } from "@/lib/media/ffmpeg";
import { dir } from "@/lib/storage";
import { ownedBy } from "./cache-owner";
import { cleanEdge, EDGE } from "./matte-edge";

/**
 * Cutting the doctor out of the background (BG cut): Robust Video Matting (MobileNetV3, ONNX), run on this computer
 * through ONNX Runtime, on the Intel graphics chip (DirectML) when it can be, else on the processor. Nothing leaves
 * the machine. The model is in tools/rvm (kept out of git); RVM_MODEL overrides it.
 */
export const RVM_MODEL = process.env.RVM_MODEL ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "rvm", "rvm_mobilenetv3_fp32.onnx");
export const matteAvailable = () => existsSync(RVM_MODEL);

/**
 * The mask is worked out at the film's own size (2026-12-17: at two thirds, scaled up, hair was jagged and a pale line of
 * the room showed round it), then its edge is cleaned (matte-edge.ts).
 */
export const MATTE = { w: 1080, h: 1920, downsample: 0.25 } as const;
/** What is kept for a b-roll: the mask, and the doctor with the room's colour taken out of the edge. */
export type Matte = { alpha: string; fg: string };

type Ort = typeof import("onnxruntime-node");
type Session = import("onnxruntime-node").InferenceSession;
let session: Promise<{ ort: Ort; s: Session }> | null = null;

/** One model session for the app, on the graphics chip if it starts there. */
function model() {
  session ??= (async () => {
    const ort = await import("onnxruntime-node");
    for (const executionProviders of [["dml"], ["cpu"]]) {
      try {
        return { ort, s: await ort.InferenceSession.create(RVM_MODEL, { executionProviders, logSeverityLevel: 3 }) };
      } catch {
        // DirectML missing or failed: the processor.
      }
    }
    throw new Error("The background-removal model could not start.");
  })();
  session.catch(() => (session = null));
  return session;
}

/** Unloads the model (its threads otherwise keep a test worker alive). The next mask loads it again. */
export async function releaseMatteModel() {
  const s = session;
  session = null;
  if (s) await (await s.catch(() => null))?.s.release();
}

/**
 * The doctor's mask for a stretch of the film: `video` gives the frames (FFmpeg input arguments and a filter chain
 * ending at MATTE.w × MATTE.h, the film's frame rate, already framed as in the film); `cuts` are the frame numbers
 * where a new kept part starts (the model's memory of earlier frames is cleared there); `rows`: how far down b-roll
 * shows. Writes a grey video, white where the doctor is, and the doctor's picture with a clean edge, and returns their
 * paths. Kept by `key`, so a later render reuses them.
 */
export async function makeMatte(opts: { owner?: string; key: string; input: string[]; chain: string; frames: number; fps: string; cuts?: number[]; rows?: number; skip?: number }): Promise<Matte> {
  const cacheDir = path.join(await dir("tmp"), "mattes");
  await mkdir(cacheDir, { recursive: true });
  const out = path.join(cacheDir, `${createHash("sha1").update(`${opts.key}|${opts.fps}|v3`).digest("hex").slice(0, 20)}.mkv`);
  const fg = out.replace(/\.mkv$/, "-fg.mp4");
  if (existsSync(out) && existsSync(fg)) {
    await ownedBy(out, opts.owner);
    return { alpha: out, fg };
  }
  const { ort, s } = await model();
  const W = MATTE.w, H = MATTE.h, N = W * H;

  const reader = spawn(FFMPEG, ["-v", "error", ...opts.input, "-filter_complex", opts.chain, "-map", "[m]", "-frames:v", String(opts.frames), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tmp = `${out}.part.mkv`;
  const writer = spawn(FFMPEG, ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${W}x${H}`, "-framerate", opts.fps, "-i", "pipe:0", "-c:v", "ffv1", tmp], {
    windowsHide: true,
    stdio: ["pipe", "ignore", "pipe"],
  });
  let log = "";
  const fgTmp = `${fg}.part.mp4`;
  const painter = spawn(
    FFMPEG,
    ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-framerate", opts.fps, "-i", "pipe:0", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv444p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", fgTmp],
    { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] },
  );
  painter.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  painter.stdin.on("error", () => {});
  const painted = new Promise<number | null>((r) => painter.on("close", r));
  reader.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stdin.on("error", () => {});
  const wrote = new Promise<number | null>((r) => writer.on("close", r));

  const zero = () => new ort.Tensor("float32", new Float32Array(1), [1, 1, 1, 1]);
  let rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
  const ratio = new ort.Tensor("float32", new Float32Array([MATTE.downsample]), [1]);
  const cuts = new Set(opts.cuts ?? []);
  const src = new Float32Array(3 * N);
  // Faster without changing a pixel (2026-12-22, measured on a 4K BG cut recording, per frame): each frame is put together
  // once as it arrives (73 → 18 ms; it was copied again with every piece of the pipe), only the outputs used are fetched
  // from the model (101 → 80 ms), and the edge is cleaned in worker threads while the model works on the next frame
  // (156 ms, which the model then no longer waits for).
  const edges = edgeWorkers();
  const cleaned: Promise<{ gray: Uint8Array; rgb: Uint8Array }>[] = [];
  const write = async (keep: number) => {
    while (cleaned.length > keep) {
      const { gray, rgb } = await cleaned.shift()!;
      if (!writer.stdin.write(gray)) await once(writer.stdin, "drain");
      if (!painter.stdin.write(rgb)) await once(painter.stdin, "drain");
    }
  };
  let ok = false;
  let frame = 0;
  try {
    for await (const rgb of frames(reader.stdout!, 3 * N)) {
      for (let i = 0; i < N; i++) {
        src[i] = rgb[3 * i] / 255;
        src[N + i] = rgb[3 * i + 1] / 255;
        src[2 * N + i] = rgb[3 * i + 2] / 255;
      }
      if (cuts.has(frame)) rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
      const o = await s.run({ src: new ort.Tensor("float32", src, [1, 3, H, W]), ...rec, downsample_ratio: ratio }, ["r1o", "r2o", "r3o", "r4o", "pha"]);
      rec = { r1i: o.r1o, r2i: o.r2o, r3i: o.r3o, r4i: o.r4o } as typeof rec;
      // The first `skip` frames only warm the model's memory up; they are not kept.
      if (frame >= (opts.skip ?? 0)) {
        cleaned.push(edges.clean(rgb, new Float32Array(o.pha.data as Float32Array), W, H, opts.rows));
        await write(edges.size * 2);
      }
      frame++;
    }
    await write(0);
    ok = true;
  } finally {
    await edges.close();
    // A failed frame stops the rest; the files are then thrown away below.
    if (!ok) await Promise.allSettled(cleaned);
    writer.stdin.end();
    painter.stdin.end();
  }
  const code = (await wrote) || (await painted);
  if (code !== 0 || frame <= (opts.skip ?? 0)) {
    await rm(tmp, { force: true });
    await rm(fgTmp, { force: true });
    throw new Error(`Could not cut the doctor out of the background: ${log.trim().split("\n").at(-1) ?? "no frames"}`);
  }
  await rename(fgTmp, fg);
  await rename(tmp, out);
  await ownedBy(out, opts.owner);
  return { alpha: out, fg };
}

/** The frames of a raw rgb24 stream, each `size` bytes, each a buffer of its own (handed to a worker thread whole). */
async function* frames(stream: NodeJS.ReadableStream, size: number): AsyncGenerator<Uint8Array> {
  let buf = new Uint8Array(new ArrayBuffer(size));
  let at = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let o = 0;
    while (o < chunk.length) {
      const k = Math.min(size - at, chunk.length - o);
      buf.set(chunk.subarray(o, o + k), at);
      at += k;
      o += k;
      if (at === size) {
        yield buf;
        buf = new Uint8Array(new ArrayBuffer(size));
        at = 0;
      }
    }
  }
}

/** Worker threads for the edge cleaning (a core or two are left for FFmpeg and the app). */
const EDGE_WORKERS = Math.max(1, Math.min(3, availableParallelism() - 4));

/**
 * The edge cleaning (cleanEdge) on worker threads, run from its own source text (it holds everything it uses). Answers
 * in the order asked. Where workers cannot start, it is done here instead, as before.
 */
function edgeWorkers() {
  const code = `const { parentPort } = require("node:worker_threads");
const cleanEdge = ${cleanEdge.toString()};
const EDGE = ${JSON.stringify(EDGE)};
parentPort.on("message", ({ id, rgb, alpha, w, h, rows }) => {
  try {
    const gray = cleanEdge(rgb, alpha, w, h, rows, EDGE);
    parentPort.postMessage({ id, gray, rgb }, [gray.buffer, rgb.buffer]);
  } catch (err) {
    parentPort.postMessage({ id, error: String((err && err.stack) || err) });
  }
});`;
  let pool: Worker[] = [];
  try {
    for (let i = 0; i < EDGE_WORKERS; i++) pool.push(new Worker(code, { eval: true }));
  } catch {
    for (const w of pool) void w.terminate();
    pool = [];
  }
  const waiting = new Map<number, { ok: (r: { gray: Uint8Array; rgb: Uint8Array }) => void; fail: (e: Error) => void }>();
  for (const w of pool) {
    w.on("message", (m: { id: number; gray?: Uint8Array; rgb?: Uint8Array; error?: string }) => {
      const p = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) p?.fail(new Error(`Cleaning the cut-out's edge failed: ${m.error}`));
      else p?.ok({ gray: m.gray!, rgb: m.rgb! });
    });
    w.on("error", (err) => {
      for (const p of waiting.values()) p.fail(err);
      waiting.clear();
    });
  }
  let next = 0;
  return {
    size: Math.max(1, pool.length),
    clean(rgb: Uint8Array, alpha: Float32Array, w: number, h: number, rows?: number): Promise<{ gray: Uint8Array; rgb: Uint8Array }> {
      if (!pool.length) return Promise.resolve({ gray: cleanEdge(rgb, alpha, w, h, rows), rgb });
      const id = next++;
      return new Promise((ok, fail) => {
        waiting.set(id, { ok, fail });
        pool[id % pool.length].postMessage({ id, rgb, alpha, w, h, rows }, [rgb.buffer as ArrayBuffer, alpha.buffer as ArrayBuffer]);
      });
    },
    close: () => Promise.all(pool.map((w) => w.terminate())),
  };
}

/** Recent cut-outs for the editor's preview, by recording, time and framing. */
const cutouts = new Map<string, Promise<Buffer>>();

/**
 * The doctor cut out of one frame, as a PNG with a clear background (the BG cut preview lays it over the b-roll):
 * `chain` frames the recording at MATTE.w × MATTE.h as the film does. The model, which learns from the frames before,
 * is shown the same frame a few times first. Same edge as the film (cleanEdge).
 */
export function cutoutPng(file: string, t: number, chain: string, out: { w: number; h: number } = { w: 540, h: 960 }): Promise<Buffer> {
  const key = `${file}|${t.toFixed(2)}|${chain}|${out.w}x${out.h}`;
  let hit = cutouts.get(key);
  if (!hit) {
    hit = makeCutout(file, t, chain, out);
    hit.catch(() => cutouts.delete(key));
    cutouts.set(key, hit);
    if (cutouts.size > 40) cutouts.delete(cutouts.keys().next().value!);
  }
  return hit;
}

async function makeCutout(file: string, t: number, chain: string, out: { w: number; h: number }): Promise<Buffer> {
  const { ort, s } = await model();
  const W = MATTE.w, H = MATTE.h, N = W * H;
  const rgb = await pipeOut(["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", chain, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  if (rgb.length < 3 * N) throw new Error("Could not read a frame of the recording.");
  const src = new Float32Array(3 * N);
  for (let i = 0; i < N; i++) {
    src[i] = rgb[3 * i] / 255;
    src[N + i] = rgb[3 * i + 1] / 255;
    src[2 * N + i] = rgb[3 * i + 2] / 255;
  }
  const zero = () => new ort.Tensor("float32", new Float32Array(1), [1, 1, 1, 1]);
  let rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
  const ratio = new ort.Tensor("float32", new Float32Array([MATTE.downsample]), [1]);
  let pha: Float32Array | null = null;
  for (let pass = 0; pass < 4; pass++) {
    const o = await s.run({ src: new ort.Tensor("float32", src, [1, 3, H, W]), ...rec, downsample_ratio: ratio });
    rec = { r1i: o.r1o, r2i: o.r2o, r3i: o.r3o, r4i: o.r4o } as typeof rec;
    pha = o.pha.data as Float32Array;
  }
  const own = Buffer.from(rgb.subarray(0, 3 * N));
  const mask = cleanEdge(own, pha!, W, H);
  const rgba = Buffer.alloc(4 * N);
  for (let i = 0; i < N; i++) {
    rgba[4 * i] = own[3 * i];
    rgba[4 * i + 1] = own[3 * i + 1];
    rgba[4 * i + 2] = own[3 * i + 2];
    rgba[4 * i + 3] = mask[i];
  }
  return pipeOut(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-i", "pipe:0", "-vf", `scale=${out.w}:${out.h}:flags=bicubic`, "-f", "image2pipe", "-vcodec", "png", "-"], rgba);
}

/** FFmpeg's output as one buffer, optionally fed `input`. */
function pipeOut(args: string[], input?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { windowsHide: true, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    const parts: Buffer[] = [];
    let log = "";
    child.stdout!.on("data", (d: Buffer) => parts.push(d));
    child.stderr!.on("data", (d: Buffer) => (log = (log + d).slice(-500)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(parts)) : reject(new Error(`FFmpeg stopped (code ${code}): ${log.trim()}`))));
    if (input) {
      child.stdin!.on("error", () => {});
      child.stdin!.end(input);
    }
  });
}
