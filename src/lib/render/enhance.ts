import { BLACKS_PIVOT, type Colour } from "./settings";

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

/**
 * What the Fortis Hospitals Mumbai channel's films look like, measured on the reference films (Shorts 1 and 2, the
 * long video, Myth vs Fact, BG cut; faces found by the face detector) and against the raw recordings behind three
 * of them:
 * - blacks deepened: the darkest tenth of the picture comes down by a quarter (long 113 → 90, Shorts 2 57 → 39);
 * - whites left where they are (223–248) and nothing made darker;
 * - skin at brightness 113–135 and colour strength 13–37 (raw recordings run richer, ≈ 40, and are toned down);
 * - skin warmth (red minus blue difference) 15–52; warmer skin is cooled (Myth vs Fact raw 57 → films ≈ 43).
 */
export const CHANNEL = {
  /** The darkest tenth of the picture is brought down to this share when it sits above `liftedBlacks`. */
  blacks: 0.75,
  // The channel's films sit at 33–48; the raw recordings behind them at 52–57.
  liftedBlacks: 50,
  /** Whites under `dullWhites` (90th percentile; the channel's films go down to 199) are brought up to `whites`. */
  dullWhites: 190,
  whites: 205,
  /** Skin brightness: a face darker than `skinLow` (under the channel's darkest, 113) is lifted towards `skinTarget`. */
  skinLow: 108,
  skinTarget: 118,
  /** Skin colour strength: outside this band it is moved towards it. */
  skinSat: { low: 12, high: 34, target: 30 },
  /** Skin warmth (V − U of the face): outside this band it is moved most of the way back into it. */
  skinWarmth: { low: 15, high: 50 },
};

/** The measurements the channel look works from: the frame's tones and, when a face was found, its skin. */
export type LookStats = { frame: { ylow: number; yhigh: number; satavg: number; uavg: number; vavg: number; yavg: number }; skin: { y: number; sat: number; u: number; v: number } | null };

/**
 * Slider settings that bring a shot to the channel's look (CHANNEL), in the same maths as `lutyuv`: exposure is a
 * 2^e gain (only ever a lift: dull whites, a dark face); Blacks lowers the shadows below skin (settings.ts `deepen`)
 * so the darkest tenth comes down to CHANNEL.blacks of itself while black, skin and whites stay; saturation scales
 * colour by 1 + s; temperature moves V − U by 24 per unit. Never makes the whites or a face darker. Without a face,
 * the picture's own measurements (enhanceFrom) with the same Blacks.
 */
export function channelLook(m: LookStats): Pick<Colour, "temperature" | "exposure" | "contrast" | "saturation" | "blacks"> {
  const C = CHANNEL;
  const f = m.frame;
  const lo = f.ylow, hi = Math.max(f.yhigh, lo + 20);
  const s = m.skin;
  // Lift: dull whites up to CHANNEL.whites, a dark face up to CHANNEL.skinTarget; the whites never past 245.
  let g = 1;
  if (hi < C.dullWhites) g = Math.max(g, C.whites / hi);
  if (s && s.y < C.skinLow) g = Math.max(g, C.skinTarget / s.y);
  g = Math.min(g, Math.max(1, 245 / hi));
  const exposure = clamp(Math.log2(g), 0, 0.5);
  const blacks = blacksFor(lo * Math.pow(2, exposure));
  if (!s) return { ...enhanceFrom({ yavg: f.yavg, ylow: f.ylow, yhigh: f.yhigh, satavg: f.satavg, uavg: f.uavg, vavg: f.vavg }), blacks };
  const contrast = 0;
  // Skin colour strength into its band.
  const S = C.skinSat;
  const saturation = s.sat > S.high ? clamp(S.target / s.sat - 1, -0.25, 0) : s.sat < S.low ? clamp(S.target / Math.max(1, s.sat) - 1, 0, 0.3) : 0;
  // Skin warmth into its band: most of the way (60 %), at most ±0.3.
  const W = C.skinWarmth;
  const warmth = s.v - s.u;
  const temperature = warmth > W.high ? clamp((-(warmth - W.high) * 0.6) / 24, -0.3, 0) : warmth < W.low ? clamp(((W.low - warmth) * 0.6) / 24, 0, 0.3) : 0;
  return { exposure: round(exposure), contrast: round(contrast), saturation: round(saturation), temperature: round(temperature), blacks: round(blacks) };
}

/** Blacks strength that brings a lifted darkest tenth (`lo`) down to CHANNEL.blacks of itself (0 when not lifted). */
function blacksFor(lo: number): number {
  const C = CHANNEL;
  if (lo <= C.liftedBlacks || lo >= BLACKS_PIVOT - 4) return 0;
  // deepen(lo, b) = lo − b·(P − lo)(lo − 16)/(P − 16) = blacks·lo.
  return clamp(((1 - C.blacks) * lo * (BLACKS_PIVOT - 16)) / ((BLACKS_PIVOT - lo) * (lo - 16)), 0, 1);
}

/** Averages the stats of several frames. */
export function averageStats(frames: PictureStats[]): PictureStats {
  const keys = ["yavg", "ylow", "yhigh", "satavg", "uavg", "vavg"] as const;
  return Object.fromEntries(keys.map((k) => [k, frames.reduce((a, f) => a + f[k], 0) / Math.max(1, frames.length)])) as PictureStats;
}
