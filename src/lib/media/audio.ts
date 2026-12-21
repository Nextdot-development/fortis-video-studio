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
  /** Stretches where only someone else is heard, faintly (findOtherVoices). */
  others: Pause[];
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

/**
 * Someone off camera (2026-12-15: the person who reads the question to the doctor, or prompts them) is heard through
 * the doctor's own microphone, far fainter. Measured on 19 recordings: the doctor's stretches of speech lie within 8 dB
 * of their usual level; the prompter's were 10–22 dB under it, the room another 20 dB lower.
 */
export const OTHER_VOICE = { below: 10, clearOfRoom: 25, minSound: 0.5, tail: { gap: 0.25, length: 0.3 } };

/**
 * Stretches between the main speaker's words in which only faint speech is heard, silences included: from where the
 * main speaker stops to where they start again (0 and the file's end at the edges). Sounds are what lies between two
 * pauses; one is faint when its loud tenth is OTHER_VOICE.below under the speaker's usual. A short soft sound right
 * after the speaker's words is the end of them. None in a recording whose room is nearly as loud as the speaker.
 */
export function findOtherVoices(levels: number[], found: { floor: number; pauses: Pause[] }): Pause[] {
  const V = OTHER_VOICE;
  const end = round(levels.length * FRAME);
  const sounds: { start: number; end: number; level: number }[] = [];
  let at = 0;
  for (const p of [...found.pauses, { start: end, end }]) {
    const part = levels.slice(Math.round(at / FRAME), Math.round(p.start / FRAME));
    if (part.length) sounds.push({ start: at, end: p.start, level: percentile(part.sort((a, b) => a - b), 0.9) });
    at = p.end;
  }
  // The speaker's usual level: the middle one, each sound counted by its length.
  const total = sounds.reduce((s, x) => s + x.end - x.start, 0);
  let seen = 0;
  const usual = [...sounds].sort((a, b) => a.level - b.level).find((x) => (seen += x.end - x.start) >= total / 2)?.level;
  if (usual === undefined || usual - found.floor < V.clearOfRoom) return [];

  const out: Pause[] = [];
  let from = 0;
  let faint = 0;
  const close = (to: number) => {
    if (faint >= V.minSound) out.push({ start: round(from), end: round(to) });
  };
  for (const s of sounds) {
    const own = s.level > usual - V.below;
    const tail = !own && from > 0 && faint === 0 && s.start - from <= V.tail.gap && s.end - s.start <= V.tail.length;
    if (own) close(s.start);
    if (own || tail) {
      from = s.end;
      faint = 0;
    } else faint += s.end - s.start;
  }
  close(end);
  return out;
}

export async function analyseAudio(file: string): Promise<AudioAnalysis> {
  const [samples, loud] = await Promise.all([decode(file), analyseLoudness(file)]);
  const per = Math.round(RATE * FRAME);
  const levels: number[] = [];
  for (let i = 0; i + per <= samples.length; i += per) {
    let sum = 0;
    for (let k = i; k < i + per; k++) sum += samples[k] * samples[k];
    levels.push(Math.max(-100, Math.round(10 * Math.log10(sum / per + 1e-12))));
  }
  const found = findPauses(levels);
  return { ...found, others: findOtherVoices(levels, found), ...loud, levels };
}

/** Gain that keeps the true peak at or under −1 dBFS. */
export const safeGain = (peak: number) => Math.round(Math.max(0, -1 - peak) * 10) / 10;

/** The speech models hear this much at a time at most, parted at pauses (seconds). */
export const PIECE = 25;

/**
 * A recording parted in the middle of its longest pauses into pieces the models can take. Nothing is left out but pieces
 * that are all silence: a pause may only be someone far quieter than the rest.
 */
export function speechPieces(pauses: Pause[], duration: number, most = PIECE): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < duration - 0.05; ) {
    let to = Math.min(duration, from + most);
    if (to < duration) {
      // The longest pause in the piece's second half, else its last one, else cut where it is full.
      const inside = pauses.map((p) => ({ at: (p.start + p.end) / 2, length: p.end - p.start })).filter((p) => p.at > from + 1 && p.at <= to);
      const best = inside.filter((p) => p.at >= from + most / 2).sort((a, b) => b.length - a.length)[0] ?? inside.at(-1);
      if (best) to = best.at;
    }
    if (!pauses.some((p) => p.start <= from + 0.01 && p.end >= to - 0.01)) out.push({ from, to });
    from = to;
  }
  return out;
}
