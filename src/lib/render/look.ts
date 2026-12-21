import { detectFaces, FACE, faceAvailable } from "@/lib/media/face";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import type { LookStats } from "./enhance";
import { framingChain, type Framing } from "./settings";

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
/** Moments of the recording measured (shares of its length). */
const MOMENTS = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88];

/** FFmpeg signalstats of one frame after `vf`. */
async function stats(file: string, t: number, vf: string) {
  const out = await ffmpegOutput(["-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", `${vf},signalstats,metadata=print:file=-`, "-f", "null", "-"]).catch(() => null);
  if (!out) return null;
  const text = out.toString();
  const g = (k: string) => Number(text.split(`lavfi.signalstats.${k}=`)[1]?.split(/\s/)[0]);
  const s = { yavg: g("YAVG"), ylow: g("YLOW"), yhigh: g("YHIGH"), satavg: g("SATAVG"), uavg: g("UAVG"), vavg: g("VAVG") };
  return Object.values(s).every(Number.isFinite) ? s : null;
}

/**
 * Measures the doctor's (or patient's) shot for the channel look (enhance.ts channelLook): at seven moments, the
 * whole picture as framed in the film, and the face (the inner part of the box the face detector finds: cheeks,
 * nose, forehead). Medians over the moments; `skin` is null when no single face was found (then the look works from
 * the picture alone).
 */
export async function measureLook(file: string, duration: number, framing: Framing, size: { w: number; h: number }): Promise<LookStats | null> {
  const W = Math.round(size.w / 4) * 2, H = Math.round(size.h / 4) * 2;
  const framed = framingChain(framing, W, H);
  const frames: NonNullable<Awaited<ReturnType<typeof stats>>>[] = [];
  const skins: { y: number; sat: number; u: number; v: number }[] = [];
  const findFaces = faceAvailable();
  for (const at of MOMENTS) {
    const t = duration * at;
    const frame = await stats(file, t, framed);
    if (!frame) continue;
    frames.push(frame);
    if (!findFaces) continue;
    const rgb = await ffmpegOutput(["-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", `${framed},scale=${FACE.inW}:${FACE.inH}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).catch(() => null);
    if (!rgb || rgb.length < FACE.inW * FACE.inH * 3) continue;
    const faces = await detectFaces(rgb);
    if (faces.length !== 1) continue;
    const b = faces[0];
    const x = b.x1 + (b.x2 - b.x1) * 0.25, y = b.y1 + (b.y2 - b.y1) * 0.3, w = (b.x2 - b.x1) * 0.5, h = (b.y2 - b.y1) * 0.45;
    if (w * W < 8 || h * H < 8) continue;
    const skin = await stats(file, t, `${framed},crop=iw*${w.toFixed(4)}:ih*${h.toFixed(4)}:iw*${x.toFixed(4)}:ih*${y.toFixed(4)}`);
    if (skin) skins.push({ y: skin.yavg, sat: skin.satavg, u: skin.uavg, v: skin.vavg });
  }
  if (!frames.length) return null;
  const m = <T>(rows: T[], k: keyof T) => median(rows.map((r) => r[k] as number));
  return {
    frame: { yavg: m(frames, "yavg"), ylow: m(frames, "ylow"), yhigh: m(frames, "yhigh"), satavg: m(frames, "satavg"), uavg: m(frames, "uavg"), vavg: m(frames, "vavg") },
    // A face in at least three moments, else the picture alone.
    skin: skins.length >= 3 ? { y: m(skins, "y"), sat: m(skins, "sat"), u: m(skins, "u"), v: m(skins, "v") } : null,
  };
}
