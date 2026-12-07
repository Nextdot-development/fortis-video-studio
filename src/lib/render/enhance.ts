import type { Colour } from "./settings";

/** Picture measurements of the doctor's shot (FFmpeg signalstats, 8-bit YUV), averaged over a few frames. */
export type PictureStats = {
  /** Average brightness. */
  yavg: number;
  /** Brightness at the 10th and 90th percentile: how spread out the tones are. */
  ylow: number;
  yhigh: number;
  /** Average colour strength. */
  satavg: number;
  /** Average blue-difference and red-difference (128 = no cast). */
  uavg: number;
  vavg: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;

/**
 * A well-lit talking head, measured in the centre of the frame (where the doctor sits). Calibrated on Shorts 2:
 * against its raw recording, the Fortis editor kept brightness and contrast, kept colour strength (≈ 15) and
 * warmed the picture a little (blue-difference −2, red-difference +1).
 */
export const TARGET = { yavg: 118, spread: 140, satavg: 14 };

/**
 * Slider settings that bring a shot towards a well-exposed, natural look. Gentle on purpose: each correction goes
 * part of the way and is capped, so a shot that is already fine is left (nearly) alone. Uses the same maths as
 * `lutyuv`: exposure is a 2^e gain, contrast stretches around mid-grey by 1 + k/2, saturation scales colour by
 * 1 + s, temperature moves blue-difference by −12t and red-difference by +12t.
 */
export function enhanceFrom(s: PictureStats): Pick<Colour, "temperature" | "exposure" | "contrast" | "saturation"> {
  // Brightness: a dark shot is lifted half of the way to the target (at most +0.5 stop). A bright one is never
  // brought down: a white coat or a white wall is meant to be bright, and darkening it turned the whites grey and
  // the whole film dull (Kalyan, wall at 247: −0.1 stop took it to 227). The Fortis channel's films sit at
  // brightness 180–196 with whites at 230–236.
  const exposure = s.yavg < TARGET.yavg - 6 ? clamp(0.5 * Math.log2(TARGET.yavg / Math.max(1, s.yavg)), 0, 0.5) : 0;
  // Contrast: only ever added, when the tones are bunched up (flat, hazy footage).
  const spread = Math.max(1, s.yhigh - s.ylow);
  const contrast = spread >= TARGET.spread ? 0 : clamp(((TARGET.spread / spread - 1) / 0.5) * 0.5, 0, 0.4);
  // Saturation: lift washed-out colour a little; never drain colour that is already rich.
  const saturation = s.satavg >= TARGET.satavg ? 0 : clamp((TARGET.satavg / Math.max(1, s.satavg) - 1) * 0.5, 0, 0.3);
  // Temperature: take out a fifth of an overall blue or orange cast (grey-world), at most ±0.25. A fifth is
  // what the editor did on Shorts 2; correcting more strips the natural warmth from skin.
  const du = s.uavg - 128;
  const dv = s.vavg - 128;
  const t = (du - dv) / 24;
  const temperature = Math.abs(t) < 0.1 ? 0 : clamp(0.2 * t, -0.25, 0.25);
  return { exposure: round(exposure), contrast: round(contrast), saturation: round(saturation), temperature: round(temperature) };
}

/** Averages the stats of several frames. */
export function averageStats(frames: PictureStats[]): PictureStats {
  const keys = ["yavg", "ylow", "yhigh", "satavg", "uavg", "vavg"] as const;
  return Object.fromEntries(keys.map((k) => [k, frames.reduce((a, f) => a + f[k], 0) / Math.max(1, frames.length)])) as PictureStats;
}
