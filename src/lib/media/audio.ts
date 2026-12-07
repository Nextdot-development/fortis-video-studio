import { spawn } from "node:child_process";
import { FFMPEG } from "./ffmpeg";

export type Pause = { start: number; end: number };

export type AudioAnalysis = {
  /** Room tone, dBFS (10th percentile of 10 ms frames). */
  floor: number;
  /** Typical speech level, dBFS (90th percentile). */
  speech: number;
  /** Frames quieter than this count as pause. */
  threshold: number;
  /** True peak, dBFS. */
  peak: number;
  /** Integrated loudness, LUFS. */
  loudness: number;
  pauses: Pause[];
  /** 10 ms frame levels in dB, rounded, for finding the quietest moment. */
  levels: number[];
};

export const FRAME = 0.01;
const RATE = 8000;
const MIN_PAUSE = 0.12;
const MAX_BLIP = 0.03;

function decode(file: string): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { windowsHide: true });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error("Could not read the recording's audio."));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4)));
    });
  });
}

/** Integrated loudness and true peak; `window` measures only that stretch (seconds). */
export function analyseLoudness(file: string, window?: { start: number; duration: number }): Promise<{ loudness: number; peak: number }> {
  const span = window ? ["-ss", window.start.toFixed(3), "-t", window.duration.toFixed(3)] : [];
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostats", ...span, "-i", file, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-4000)));
    child.on("error", reject);
    child.on("close", () => {
      const i = /I:\s+(-?[\d.]+|-inf) LUFS/.exec(log.slice(log.lastIndexOf("Summary")));
      const p = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(log.slice(log.lastIndexOf("Summary")));
      const num = (m: RegExpExecArray | null) => (m && m[1] !== "-inf" ? Number(m[1]) : -70);
      resolve({ loudness: num(i), peak: num(p) });
    });
  });
}

/**
 * Silences of at least `min` seconds quieter than `db` dBFS (FFmpeg silencedetect). For clean, generated speech
 * (an ElevenLabs file): its gaps are digital silence, so findPauses' room-tone threshold sits too low to see them.
 */
export function silences(file: string, db = -40, min = 0.3): Promise<Pause[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", `silencedetect=n=${db}dB:d=${min}`, "-f", "null", "-"], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log += d.toString()));
    child.on("error", reject);
    child.on("close", () => {
      const out: Pause[] = [];
      let start: number | null = null;
      for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
        if (m[1] === "start") start = Math.max(0, Number(m[2]));
        else if (start !== null) {
          out.push({ start, end: Number(m[2]) });
          start = null;
        }
      }
      // Silence running to the end of the file has a start and no end.
      if (start !== null) out.push({ start, end: Infinity });
      resolve(out);
    });
  });
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? -90;

/** Finds pauses from the levels, using a threshold set between the noise floor and speech. */
export function findPauses(levels: number[], opts: { threshold?: number } = {}) {
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = percentile(sorted, 0.1);
  const speech = percentile(sorted, 0.9);
  const threshold = opts.threshold ?? floor + Math.max(6, (speech - floor) * 0.3);
  const quiet = levels.map((l) => l < threshold);
  // Ignore loud blips shorter than MAX_BLIP inside a pause (clicks, breaths).
  const blip = Math.round(MAX_BLIP / FRAME);
  for (let i = 0; i < quiet.length; ) {
    if (quiet[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < quiet.length && !quiet[j]) j++;
    if (j - i <= blip && i > 0 && j < quiet.length) quiet.fill(true, i, j);
    i = j;
  }
  const pauses: Pause[] = [];
  for (let i = 0; i < quiet.length; ) {
    if (!quiet[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < quiet.length && quiet[j]) j++;
    if ((j - i) * FRAME >= MIN_PAUSE) pauses.push({ start: round(i * FRAME), end: round(j * FRAME) });
    i = j;
  }
  return { floor, speech, threshold, pauses };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export async function analyseAudio(file: string): Promise<AudioAnalysis> {
  const [samples, loud] = await Promise.all([decode(file), analyseLoudness(file)]);
  const per = Math.round(RATE * FRAME);
  const levels: number[] = [];
  for (let i = 0; i + per <= samples.length; i += per) {
    let sum = 0;
    for (let k = i; k < i + per; k++) sum += samples[k] * samples[k];
    levels.push(Math.max(-100, Math.round(10 * Math.log10(sum / per + 1e-12))));
  }
  return { ...findPauses(levels), ...loud, levels };
}

/** Gain that keeps the true peak at or under −1 dBFS. */
export const safeGain = (peak: number) => Math.round(Math.max(0, -1 - peak) * 10) / 10;
