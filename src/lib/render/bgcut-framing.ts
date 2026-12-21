import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { FFMPEG } from "@/lib/media/ffmpeg";
import { detectFaces, FACE, faceAvailable, type Face } from "@/lib/media/face";
import type { Framing } from "./settings";

/**
 * BG cut frames the doctor as its sample does (public/brand/BgCutSample.mp4, measured at nine moments 6–42 s): the
 * face about 15 % of the frame tall, its top 31.5 % down, in the middle. A recording with more room above the head is
 * zoomed in until the face sits as low (the editors, 2026-12-10: "upar headspace bohot hai"); never past `maxZoom`,
 * so the picture stays sharp, and never zoomed out.
 */
export const BGCUT_FACE = { top: 0.315, height: 0.152, centre: 0.51, maxZoom: 1.6 } as const;

/** The film's shape (BG cut is 9:16). */
const FRAME = 1080 / 1920;

/** The framing that puts `face` (shares of the recording) where the sample has it; `aspect`: the recording's width / height. */
export function framingForFace(face: Pick<Face, "x1" | "y1" | "x2" | "y2">, aspect: number): Framing {
  const F = BGCUT_FACE;
  // The share of the recording the frame shows across and down before zooming.
  const cw0 = Math.min(1, FRAME / aspect);
  const ch0 = Math.min(1, aspect / FRAME);
  const height = face.y2 - face.y1;
  if (!(height > 0.01) || !(face.y1 >= 0)) return { zoom: 1, x: 0.5, y: 0.5 };
  // Big enough to show the face at the sample's size, and to bring its top down to the sample's.
  const need = Math.max((F.height * ch0) / height, face.y1 > 0 ? (F.top * ch0) / face.y1 : 1);
  const zoom = Math.round(Math.min(F.maxZoom, Math.max(1, need)) * 100) / 100;
  const cw = cw0 / zoom;
  const ch = ch0 / zoom;
  const top = Math.min(Math.max(0, face.y1 - F.top * ch), 1 - ch);
  const left = Math.min(Math.max(0, (face.x1 + face.x2) / 2 - F.centre * cw), 1 - cw);
  const pos = (offset: number, span: number) => (span < 0.999 ? Math.round((offset / (1 - span)) * 1000) / 1000 : 0.5);
  return { zoom, x: pos(left, cw), y: pos(top, ch) };
}

const run = promisify(execFile);

/**
 * The doctor's face in the recording: found at five moments across it (10–90 %), the middle box of each edge (one odd
 * frame, a hand or a turn, does not move it). Null when no face is found or the face model is missing.
 */
export async function recordingFace(file: string, duration: number): Promise<Face | null> {
  if (!faceAvailable() || !(duration > 0)) return null;
  const found: Face[] = [];
  for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const { stdout } = await run(
      FFMPEG,
      ["-v", "error", "-ss", (duration * share).toFixed(2), "-i", file, "-frames:v", "1", "-vf", `scale=${FACE.inW}:${FACE.inH},format=rgb24`, "-f", "rawvideo", "-"],
      { encoding: "buffer", maxBuffer: 1 << 24, windowsHide: true },
    ).catch(() => ({ stdout: Buffer.alloc(0) }));
    if (stdout.length < FACE.inW * FACE.inH * 3) continue;
    const face = (await detectFaces(new Uint8Array(stdout)))[0];
    if (face) found.push(face);
  }
  if (found.length < 2) return null;
  const mid = (k: keyof Face) => found.map((f) => f[k]).sort((a, b) => a - b)[Math.floor(found.length / 2)];
  return { x1: mid("x1"), y1: mid("y1"), x2: mid("x2"), y2: mid("y2"), score: mid("score") };
}
