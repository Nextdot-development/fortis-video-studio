import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { dir } from "@/lib/storage";
import { ownedBy } from "./cache-owner";

/**
 * Patient testimonials: the patient's face is blurred everywhere. Faces are found by Ultra-Light-Fast-Generic-Face-
 * Detector (RFB-320, ONNX, 1.3 MB) on this computer through ONNX Runtime; nothing leaves the machine. The model is in
 * tools/face (kept out of git); FACE_MODEL overrides it.
 */
export const FACE_MODEL = process.env.FACE_MODEL ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "face", "version-RFB-320.onnx");
export const faceAvailable = () => existsSync(FACE_MODEL);

/** The detector's input (the whole frame squeezed to it), and the mask's size (scaled up softly to the film). */
export const FACE = { inW: 320, inH: 240, maskW: 270, maskH: 480, score: 0.7 } as const;
/**
 * Area blurred around a face, as a multiple of the detector's box (it covers forehead to chin; the blur also takes
 * the hairline, ears and jaw), and how long a face is still blurred after the detector last saw it (a turned head).
 */
const GROW = { w: 1.5, h: 1.6, up: 0.08 };
const HOLD_FRAMES = 20;

export type Face = { x1: number; y1: number; x2: number; y2: number; score: number };

type Ort = typeof import("onnxruntime-node");
let session: Promise<{ ort: Ort; s: import("onnxruntime-node").InferenceSession }> | null = null;
function model() {
  session ??= (async () => {
    const ort = await import("onnxruntime-node");
    return { ort, s: await ort.InferenceSession.create(FACE_MODEL, { logSeverityLevel: 3 }) };
  })();
  session.catch(() => (session = null));
  return session;
}

/** Unloads the model (its threads otherwise keep a test worker alive). */
export async function releaseFaceModel() {
  const s = session;
  session = null;
  if (s) await (await s.catch(() => null))?.s.release();
}

const iou = (a: Face, b: Face) => {
  const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const i = w * h;
  return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i || 1);
};

/** Faces in one frame (RGB, FACE.inW × FACE.inH), as shares of the frame, overlapping finds merged. */
export async function detectFaces(rgb: Uint8Array): Promise<Face[]> {
  const { ort, s } = await model();
  const N = FACE.inW * FACE.inH;
  const input = new Float32Array(3 * N);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) input[c * N + i] = (rgb[3 * i + c] - 127) / 128;
  const o = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, FACE.inH, FACE.inW]) });
  const scores = o.scores.data as Float32Array;
  const boxes = o.boxes.data as Float32Array;
  const found: Face[] = [];
  for (let i = 0; i < scores.length / 2; i++) {
    const score = scores[2 * i + 1];
    if (score >= FACE.score) found.push({ x1: boxes[4 * i], y1: boxes[4 * i + 1], x2: boxes[4 * i + 2], y2: boxes[4 * i + 3], score });
  }
  found.sort((a, b) => b.score - a.score);
  const kept: Face[] = [];
  for (const f of found) if (!kept.some((k) => iou(k, f) > 0.3)) kept.push(f);
  return kept;
}

/** Follows faces from frame to frame: smooths each one's box and keeps it a moment when the detector misses it. */
export class FaceTracker {
  private tracks: { box: Face; missed: number }[] = [];
  reset() {
    this.tracks = [];
  }
  update(found: Face[]): Face[] {
    const used = new Set<number>();
    for (const t of this.tracks) {
      let best = -1, bestIou = 0.1;
      found.forEach((f, i) => {
        const v = iou(t.box, f);
        if (!used.has(i) && v > bestIou) [best, bestIou] = [i, v];
      });
      if (best >= 0) {
        used.add(best);
        const f = found[best];
        const k = 0.6;
        t.box = { x1: t.box.x1 + k * (f.x1 - t.box.x1), y1: t.box.y1 + k * (f.y1 - t.box.y1), x2: t.box.x2 + k * (f.x2 - t.box.x2), y2: t.box.y2 + k * (f.y2 - t.box.y2), score: f.score };
        t.missed = 0;
      } else t.missed++;
    }
    found.forEach((f, i) => !used.has(i) && this.tracks.push({ box: f, missed: 0 }));
    this.tracks = this.tracks.filter((t) => t.missed <= HOLD_FRAMES);
    return this.tracks.map((t) => t.box);
  }
}

/** A grey mask (w × h), white over each face (an oval grown from its box) with a soft edge. */
export function faceMaskFrame(faces: Face[], w: number = FACE.maskW, h: number = FACE.maskH): Buffer {
  const out = Buffer.alloc(w * h);
  for (const f of faces) {
    const cx = ((f.x1 + f.x2) / 2) * w;
    const cy = ((f.y1 + f.y2) / 2 - GROW.up * (f.y2 - f.y1)) * h;
    const rx = (((f.x2 - f.x1) * GROW.w) / 2) * w;
    const ry = (((f.y2 - f.y1) * GROW.h) / 2) * h;
    for (let y = Math.max(0, Math.floor(cy - ry * 1.2)); y < Math.min(h, Math.ceil(cy + ry * 1.2)); y++)
      for (let x = Math.max(0, Math.floor(cx - rx * 1.2)); x < Math.min(w, Math.ceil(cx + rx * 1.2)); x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const v = Math.round(Math.min(1, Math.max(0, (1.25 - d) / 0.35)) * 255);
        if (v > out[y * w + x]) out[y * w + x] = v;
      }
  }
  return out;
}

/**
 * A mask video of the faces in a stretch of film: `input`/`chain` give the frames (the chain must end at [m],
 * FACE.inW × FACE.inH RGB, at the film's rate); `cuts` are frame numbers where a new shot starts (tracking restarts).
 * Kept by `key`, so a later render reuses it.
 */
export async function makeFaceMask(opts: { owner?: string; key: string; input: string[]; chain: string; frames: number; fps: string; cuts?: number[] }): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "faces");
  await mkdir(cacheDir, { recursive: true });
  const out = path.join(cacheDir, `${createHash("sha1").update(`${opts.key}|${opts.fps}|v1`).digest("hex").slice(0, 20)}.mkv`);
  await ownedBy(out, opts.owner);
  if (existsSync(out)) return out;
  const W = FACE.maskW, H = FACE.maskH, N = FACE.inW * FACE.inH * 3;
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
  reader.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stdin.on("error", () => {});
  const wrote = new Promise<number | null>((r) => writer.on("close", r));
  const tracker = new FaceTracker();
  const cuts = new Set(opts.cuts ?? []);
  let pending: Buffer = Buffer.alloc(0);
  let frame = 0;
  try {
    for await (const chunk of reader.stdout as AsyncIterable<Buffer>) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= N) {
        const rgb = pending.subarray(0, N);
        pending = pending.subarray(N);
        if (cuts.has(frame)) tracker.reset();
        const mask = faceMaskFrame(tracker.update(await detectFaces(rgb)));
        if (!writer.stdin.write(mask)) await once(writer.stdin, "drain");
        frame++;
      }
    }
  } finally {
    writer.stdin.end();
  }
  const code = await wrote;
  if (code !== 0 || frame === 0) {
    await rm(tmp, { force: true });
    throw new Error(`Could not find the faces to blur: ${log.trim().split("\n").at(-1) ?? "no frames"}`);
  }
  await rename(tmp, out);
  return out;
}

/** FFmpeg filter that blurs `[src]` where `[mask]` (any size) is white, for a picture of w × h. */
export function blurWhere(src: string, mask: string, w: number, h: number, out: string, n = 0): string[] {
  // Strong enough that the face cannot be recognised at any size (a share of the picture's width).
  const sigma = Math.max(12, Math.round(w / 32));
  return [
    `[${src}]split[fo${n}][fb${n}]`,
    `[fb${n}]gblur=sigma=${sigma}:steps=3[fbl${n}]`,
    `[${mask}]scale=${w}:${h}:flags=bicubic,format=gray[fm${n}]`,
    `[fbl${n}][fm${n}]alphamerge[fa${n}]`,
    `[fo${n}][fa${n}]overlay=format=auto[${out}]`,
  ];
}

/**
 * A copy of a b-roll file with every face blurred (the before and after photos of the patient, clips of them). Kept
 * by the file's content. Returns the original path when no face is found.
 */
export async function blurFacesInFile(file: string, kind: "photo" | "video", fps: string): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "faces");
  await mkdir(cacheDir, { recursive: true });
  const hash = createHash("sha1").update(await readFile(file)).digest("hex").slice(0, 20);
  const out = path.join(cacheDir, `${hash}${kind === "photo" ? ".png" : ".mp4"}`);
  const none = path.join(cacheDir, `${hash}.none`);
  // Made from this b-roll file: it goes when the file does.
  await ownedBy(out, file);
  if (existsSync(out)) return out;
  if (existsSync(none)) return file;
  const info = await probe(file);
  const w = info.width - (info.width % 2), h = info.height - (info.height % 2);
  const [num, den = "1"] = fps.split("/");
  const frames = kind === "photo" ? 1 : Math.max(1, Math.round((info.duration * Number(num)) / Number(den)));
  const mask = await makeFaceMask({
    owner: file,
    key: `file:${hash}`,
    input: ["-i", file],
    chain: `[0:v]scale=${FACE.inW}:${FACE.inH},fps=${fps},format=rgb24[m]`,
    frames,
    fps,
  });
  // No face anywhere: nothing to blur.
  const peak = await maskPeak(mask);
  if (peak < 16) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(none, "");
    return file;
  }
  const tmp = `${out}.part${path.extname(out)}`;
  const graph = [`[0:v]scale=${w}:${h},setsar=1,format=yuv444p[src]`, ...blurWhere("src", "1:v", w, h, "out")];
  if (kind === "photo") {
    await ffmpeg(["-i", file, "-i", mask, "-filter_complex", graph.join(";"), "-map", "[out]", "-frames:v", "1", tmp]);
  } else {
    await ffmpeg(["-i", file, "-i", mask, "-filter_complex", graph.join(";").replace("[0:v]", `[0:v]fps=${fps},`), "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "copy", tmp]);
  }
  await rename(tmp, out);
  return out;
}

/** Brightest value in a mask video (0 when no face was found anywhere). */
async function maskPeak(file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YMAX", "-f", "null", "-"], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log += d.toString()));
    child.on("error", reject);
    child.on("close", () => resolve(Math.max(0, ...[...log.matchAll(/YMAX=(\d+)/g)].map((m) => Number(m[1])))));
  });
}
