import { ffmpegOutput } from "@/lib/media/ffmpeg";

/** Low-resolution copy the photo is judged on (same shape as the film). */
const GRID = { w: 160, h: 90 };
/** Share of the border that must be one colour for the photo to count as a graphic on a plain background. */
const PLAIN_BORDER = 0.85;
/** Share of the whole picture that must be that background colour. */
const MOSTLY_PLAIN = 0.6;
/** How far (0–255 per channel, summed) a pixel may be from the background and still count as background. */
const NEAR = 60;
/** Share of the subtitle band that must hold content for the photo to be moved out of its way. */
const INK = 0.01;

export type GraphicFit = { color: string; height: number };

/**
 * A graphic b-roll photo (chart, gauge, infographic: a plain background all round its edge) with content where the
 * subtitles sit would be hidden under them ("Total Cholesterol Levels" under the subtitle box). Such a photo is
 * shown whole above the subtitles instead, on its own background colour: returns that colour and the height it
 * fits into. Null for a photo that can stay full screen (a real scene, or nothing under the subtitles).
 */
export async function graphicFit(file: string, W: number, H: number, subtitleTop: number): Promise<GraphicFit | null> {
  const raw = await ffmpegOutput([
    "-i", file, "-frames:v", "1",
    "-vf", `scale=${GRID.w}:${GRID.h}:force_original_aspect_ratio=increase,crop=${GRID.w}:${GRID.h},format=rgb24`,
    "-f", "rawvideo", "-",
  ]).catch(() => null);
  if (!raw || raw.length < GRID.w * GRID.h * 3) return null;
  const px = (x: number, y: number) => {
    const i = (y * GRID.w + x) * 3;
    return [raw[i], raw[i + 1], raw[i + 2]];
  };
  const edge: number[][] = [];
  for (let x = 0; x < GRID.w; x++) edge.push(px(x, 0), px(x, GRID.h - 1));
  for (let y = 1; y < GRID.h - 1; y++) edge.push(px(0, y), px(GRID.w - 1, y));
  const median = [0, 1, 2].map((k) => edge.map((p) => p[k]).sort((a, b) => a - b)[edge.length >> 1]);
  const dist = (p: number[]) => Math.abs(p[0] - median[0]) + Math.abs(p[1] - median[1]) + Math.abs(p[2] - median[2]);
  if (edge.filter((p) => dist(p) <= NEAR).length / edge.length < PLAIN_BORDER) return null;
  // Mostly background (a 3D scene with a dark rim is not), and nothing running off the bottom edge (a portrait clip
  // with plain side bars is a scene, cropped to fill like any other).
  let plain = 0;
  for (let y = 0; y < GRID.h; y++) for (let x = 0; x < GRID.w; x++) if (dist(px(x, y)) <= NEAR) plain++;
  if (plain / (GRID.w * GRID.h) < MOSTLY_PLAIN) return null;
  let bottom = 0;
  for (let y = GRID.h - 2; y < GRID.h; y++) for (let x = 0; x < GRID.w; x++) if (dist(px(x, y)) > NEAR) bottom++;
  if (bottom / (2 * GRID.w) > 0.02) return null;
  const y0 = Math.floor((subtitleTop / H) * GRID.h);
  let ink = 0;
  let all = 0;
  for (let y = y0; y < GRID.h; y++)
    for (let x = 0; x < GRID.w; x++) {
      all++;
      if (dist(px(x, y)) > NEAR) ink++;
    }
  if (all === 0 || ink / all < INK) return null;
  const color = median.map((v) => v.toString(16).padStart(2, "0")).join("");
  // A little air between the graphic and the subtitles.
  return { color, height: Math.max(Math.round(H * 0.6), Math.round(subtitleTop - H * 0.03)) };
}

/** FFmpeg chain: the whole photo fitted into W × height, centred, on its background colour filling the frame. */
export function graphicFitChain(fit: GraphicFit, W: number, H: number): string {
  return `scale=${W}:${fit.height}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(${fit.height}-ih)/2:color=0x${fit.color}`;
}
