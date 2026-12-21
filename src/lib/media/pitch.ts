import { ffmpegOutput } from "./ffmpeg";

/**
 * How high a voice sits: the median pitch (Hz) of its voiced moments, found by autocorrelation on 40 ms frames of
 * the given stretches (at most `limit` seconds). Myth vs Fact uses it to set the question voice to the doctor's pitch
 * (the user, 2026-12-18). Null when too little was voiced to tell.
 */
export async function voicePitch(file: string, ranges: { from: number; to: number }[], limit = 60): Promise<number | null> {
  const R = 16000;
  const keep: { from: number; to: number }[] = [];
  let left = limit;
  for (const r of ranges) {
    if (left <= 0) break;
    const to = Math.min(r.to, r.from + left);
    if (to > r.from) keep.push({ from: r.from, to });
    left -= to - r.from;
  }
  if (!keep.length) return null;
  const select = keep.map((s) => `between(t,${s.from.toFixed(3)},${s.to.toFixed(3)})`).join("+");
  const raw = await ffmpegOutput(["-v", "error", "-i", file, "-vn", "-af", `aselect='${select}',asetpts=N/SR/TB,highpass=f=60,lowpass=f=1000`, "-ac", "1", "-ar", String(R), "-f", "f32le", "-"]);
  const x = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  return medianPitch(x, R);
}

/** The median pitch of the voiced frames of `x` (mono, `rate` Hz), 70–400 Hz; null under 20 voiced frames. */
export function medianPitch(x: Float32Array, rate: number): number | null {
  const N = Math.round(rate * 0.04), hop = Math.round(N / 2);
  const minLag = Math.floor(rate / 400), maxLag = Math.ceil(rate / 70);
  const frames: { rms: number; at: number }[] = [];
  for (let at = 0; at + N + maxLag <= x.length; at += hop) {
    let e = 0;
    for (let i = 0; i < N; i++) e += x[at + i] * x[at + i];
    frames.push({ rms: Math.sqrt(e / N), at });
  }
  if (!frames.length) return null;
  // The louder half of the frames: speech, not the gaps between words.
  const sorted = frames.map((f) => f.rms).sort((a, b) => a - b);
  const gate = Math.max(1e-4, sorted[Math.floor(sorted.length * 0.5)]);
  const found: number[] = [];
  const r = new Float64Array(maxLag + 2);
  for (const f of frames) {
    if (f.rms < gate) continue;
    let r0 = 0;
    for (let i = 0; i < N; i++) r0 += x[f.at + i] * x[f.at + i];
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0, e2 = 0;
      for (let i = 0; i < N; i++) {
        s += x[f.at + i] * x[f.at + i + lag];
        e2 += x[f.at + i + lag] * x[f.at + i + lag];
      }
      r[lag] = s / Math.sqrt(r0 * e2 + 1e-12);
    }
    let best = minLag;
    for (let lag = minLag; lag <= maxLag; lag++) if (r[lag] > r[best]) best = lag;
    if (r[best] < 0.6) continue;
    // A peak at half the lag almost as strong is the true pitch (no octave too low).
    const half = Math.round(best / 2);
    if (half >= minLag && r[half] > 0.9 * r[best]) best = half;
    const a = r[best - 1], b = r[best], c = r[best + 1];
    const shift = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c);
    found.push(rate / (best + shift));
  }
  if (found.length < 20) return null;
  found.sort((p, q) => p - q);
  return found[Math.floor(found.length / 2)];
}

/** Semitones that take `from` Hz to `to` Hz. */
export const semitones = (from: number, to: number) => 12 * Math.log2(to / from);
