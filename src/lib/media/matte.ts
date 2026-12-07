import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { FFMPEG } from "@/lib/media/ffmpeg";
import { dir } from "@/lib/storage";

/**
 * Cutting the doctor out of the background (BG cut): Robust Video Matting (MobileNetV3, ONNX), run on this computer
 * through ONNX Runtime, on the Intel graphics chip (DirectML) when it can be, else on the processor. Nothing leaves
 * the machine. The model is in tools/rvm (kept out of git); RVM_MODEL overrides it.
 */
export const RVM_MODEL = process.env.RVM_MODEL ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "rvm", "rvm_mobilenetv3_fp32.onnx");
export const matteAvailable = () => existsSync(RVM_MODEL);

/** The mask is worked out at half size (43 ms a frame on the Iris Xe) and scaled up, softly, to the film. */
export const MATTE = { w: 540, h: 960, downsample: 0.4 } as const;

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
 * where a new kept part starts (the model's memory of earlier frames is cleared there). Writes a grey video, white
 * where the doctor is, and returns its path. Kept by `key`, so a later render reuses it.
 */
export async function makeMatte(opts: { key: string; input: string[]; chain: string; frames: number; fps: string; cuts?: number[] }): Promise<string> {
  const cacheDir = path.join(await dir("tmp"), "mattes");
  await mkdir(cacheDir, { recursive: true });
  const out = path.join(cacheDir, `${createHash("sha1").update(`${opts.key}|${opts.fps}|v1`).digest("hex").slice(0, 20)}.mkv`);
  if (existsSync(out)) return out;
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
  reader.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-1500)));
  writer.stdin.on("error", () => {});
  const wrote = new Promise<number | null>((r) => writer.on("close", r));

  const zero = () => new ort.Tensor("float32", new Float32Array(1), [1, 1, 1, 1]);
  let rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
  const ratio = new ort.Tensor("float32", new Float32Array([MATTE.downsample]), [1]);
  const cuts = new Set(opts.cuts ?? []);
  const src = new Float32Array(3 * N);
  let pending: Buffer = Buffer.alloc(0);
  let frame = 0;
  try {
    for await (const chunk of reader.stdout as AsyncIterable<Buffer>) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= 3 * N) {
        const rgb = pending.subarray(0, 3 * N);
        pending = pending.subarray(3 * N);
        for (let i = 0; i < N; i++) {
          src[i] = rgb[3 * i] / 255;
          src[N + i] = rgb[3 * i + 1] / 255;
          src[2 * N + i] = rgb[3 * i + 2] / 255;
        }
        if (cuts.has(frame)) rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
        const o = await s.run({ src: new ort.Tensor("float32", src, [1, 3, H, W]), ...rec, downsample_ratio: ratio });
        rec = { r1i: o.r1o, r2i: o.r2o, r3i: o.r3o, r4i: o.r4o } as typeof rec;
        const pha = o.pha.data as Float32Array;
        const gray = Buffer.alloc(N);
        for (let i = 0; i < N; i++) gray[i] = Math.max(0, Math.min(255, Math.round(pha[i] * 255)));
        if (!writer.stdin.write(gray)) await once(writer.stdin, "drain");
        frame++;
      }
    }
  } finally {
    writer.stdin.end();
  }
  const code = await wrote;
  if (code !== 0 || frame === 0) {
    await rm(tmp, { force: true });
    throw new Error(`Could not cut the doctor out of the background: ${log.trim().split("\n").at(-1) ?? "no frames"}`);
  }
  await rename(tmp, out);
  return out;
}
