import { existsSync } from "node:fs";
import path from "node:path";
import type { Pause } from "./audio";
import { ffmpegOutput } from "./ffmpeg";

/**
 * Tells voices apart (2026-12-15): CAM++ (3D-Speaker, trained on VoxCeleb, ONNX, 28 MB) turns a second or two of speech
 * into numbers that are alike for one person and not for two. Runs on this computer through ONNX Runtime; nothing
 * leaves it. The model is in tools/speaker (kept out of git); SPEAKER_MODEL overrides it.
 */
export const SPEAKER_MODEL = process.env.SPEAKER_MODEL ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "speaker", "campplus_en_voxceleb_16k.onnx");
export const speakerAvailable = () => existsSync(SPEAKER_MODEL);

const RATE = 16000;
type Ort = typeof import("onnxruntime-node");
let session: Promise<{ ort: Ort; s: import("onnxruntime-node").InferenceSession }> | null = null;
function model() {
  session ??= (async () => {
    const ort = await import("onnxruntime-node");
    return { ort, s: await ort.InferenceSession.create(SPEAKER_MODEL, { executionProviders: ["cpu"], logSeverityLevel: 3 }) };
  })();
  session.catch(() => (session = null));
  return session;
}

/** Unloads the model (its threads otherwise keep a test worker alive). */
export async function releaseSpeakerModel() {
  const s = session;
  session = null;
  if (s) await (await s.catch(() => null))?.s.release();
}

const BINS = 80;
const WIN = 400;
const HOP = 160;
const FFT = 512;
const mel = (f: number) => 1127 * Math.log(1 + f / 700);
/** Triangular mel filters (Kaldi's: 20 Hz to 8 kHz), each as its first FFT bin and weights. */
const FILTERS = (() => {
  const lo = mel(20), step = (mel(RATE / 2) - lo) / (BINS + 1);
  return Array.from({ length: BINS }, (_, b) => {
    const left = lo + b * step;
    const w: number[] = [];
    let first = -1;
    for (let k = 0; k < FFT / 2; k++) {
      const m = mel((k * RATE) / FFT);
      if (m <= left || m >= left + 2 * step) continue;
      if (first < 0) first = k;
      w.push(m <= left + step ? (m - left) / step : (left + 2 * step - m) / step);
    }
    return { first: Math.max(0, first), w };
  });
})();
const WINDOW = Float64Array.from({ length: WIN }, (_, i) => Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)), 0.85));

/** Power spectrum of `re` (FFT samples, real), in place. */
function power(re: Float64Array, im: Float64Array) {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= FFT; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < FFT; i += len)
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k);
        const p = i + k, q = p + len / 2;
        const x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
        re[q] = re[p] - x;
        im[q] = im[p] - y;
        re[p] += x;
        im[p] += y;
      }
  }
  for (let k = 0; k < FFT / 2; k++) re[k] = re[k] * re[k] + im[k] * im[k];
}

/** Log mel energies as the model was trained on (Kaldi's fbank), each band's mean taken out. */
function features(x: Float32Array): { data: Float32Array; frames: number } {
  const frames = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
  const data = new Float32Array(frames * BINS);
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  for (let t = 0; t < frames; t++) {
    re.fill(0);
    im.fill(0);
    let mean = 0;
    for (let i = 0; i < WIN; i++) mean += x[t * HOP + i];
    mean /= WIN;
    for (let i = WIN - 1; i >= 0; i--) re[i] = (x[t * HOP + i] - mean - 0.97 * (x[t * HOP + Math.max(0, i - 1)] - mean)) * WINDOW[i];
    power(re, im);
    FILTERS.forEach((f, b) => {
      let e = 0;
      for (let k = 0; k < f.w.length; k++) e += re[f.first + k] * f.w[k];
      data[t * BINS + b] = Math.log(Math.max(e, 1e-10));
    });
  }
  for (let b = 0; b < BINS; b++) {
    let m = 0;
    for (let t = 0; t < frames; t++) m += data[t * BINS + b];
    m /= frames || 1;
    for (let t = 0; t < frames; t++) data[t * BINS + b] -= m;
  }
  return { data, frames };
}

const unit = (v: ArrayLike<number>) => {
  const out = Float32Array.from(v);
  const n = Math.hypot(...out) || 1;
  return out.map((x) => x / n);
};
export const alike = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0);

/** One stretch of speech (16 kHz samples) as the model's numbers, length 1. */
export async function voiceOf(samples: Float32Array): Promise<Float32Array> {
  const { ort, s } = await model();
  const { data, frames } = features(samples);
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, [1, frames, BINS]) });
  return unit(out[s.outputNames[0]].data as Float32Array);
}

export async function samplesOf(file: string): Promise<Float32Array> {
  const b = await ffmpegOutput(["-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + Math.floor(b.length / 4) * 4));
}

export type Sound = { start: number; end: number };
/** What lies between the pauses. */
export function soundsBetween(pauses: Pause[], duration: number): Sound[] {
  const out: Sound[] = [];
  let at = 0;
  for (const p of [...pauses, { start: duration, end: duration }]) {
    if (p.start - at > 0.02) out.push({ start: at, end: p.start });
    at = Math.max(at, p.end);
  }
  return out;
}

/**
 * Likeness to the doctor's voice (0–1), measured on nine recordings with known speakers: the doctor's sounds of 0.6 s
 * or more scored 0.34–0.9 (from 1.5 s, 0.6 or more), everyone else's −0.14–0.24. Shorter ones overlap (the doctor's
 * down to −0.07), so a short sound also has to be far quieter than the doctor (a doctor's soft "Thank you" was 8 dB
 * under) or beside someone else's speech.
 */
export const VOICE = { other: 0.28, faintOther: 0.4, sure: 0.6, shortest: 0.25, below: 8, shortBelow: 14, beside: 1.5, window: 1.5, hop: 0.5, share: 0.4 };

/** A stretch without the doctor; `first` and `last`: where the other person's own sound starts and ends in it. */
export type OtherVoice = { start: number; end: number; first?: number; last?: number };
/** `soft`: the soft beginning or end of a longer sound (softEnds), whose loud part is judged on the whole sound. */
type Heard = Sound & { score: number | null; level: number; soft?: boolean };

/**
 * Stretches where only people other than the main speaker are heard, from each sound's likeness to the main speaker and
 * its loudness against theirs (`usual`, dB): from where the main speaker stops to where they start again.
 */
export function otherVoices(sounds: Heard[], usual: number, duration: number): OtherVoice[] {
  const V = VOICE;
  const length = (s: Sound) => s.end - s.start;
  const kind: ("doctor" | "other" | "unsure")[] = sounds.map((s) => {
    if (s.score === null || s.soft) return "unsure";
    const faint = usual - s.level >= V.below;
    if (length(s) >= V.sure) return s.score < (faint ? V.faintOther : V.other) ? "other" : "doctor";
    return s.score < V.other ? (usual - s.level >= V.shortBelow ? "other" : "unsure") : "doctor";
  });
  // Short sounds go with who speaks beside them: someone else close by, else the doctor.
  const near = (i: number, what: "doctor" | "other", gap: number) =>
    [-1, 1].some((d) => {
      const n = sounds[i + d];
      return n && kind[i + d] === what && (d < 0 ? sounds[i].start - n.end : n.start - sounds[i].end) <= gap;
    });
  // The soft start or end of the doctor's sound: theirs, unless it follows or leads into someone else's speech and is not
  // in the doctor's voice.
  sounds.forEach((s, i) => {
    if (!s.soft) return;
    const outer = sounds[i + 1]?.start === s.end ? i - 1 : i + 1;
    const n = sounds[outer];
    const gap = n ? Math.max(n.start - s.end, s.start - n.end) : Infinity;
    const theirs = n && gap <= V.beside && (kind[outer] === "other" || (kind[outer] === "unsure" && near(outer, "other", V.beside)));
    kind[i] = theirs && (s.score === null || s.score < V.faintOther) ? "other" : "doctor";
  });
  sounds.forEach((s, i) => {
    if (kind[i] !== "unsure") return;
    const other = near(i, "other", V.beside) && !near(i, "doctor", V.shortest);
    // Too short to be judged and beside no one: a click or a breath; it neither ends nor makes a stretch.
    if (other) kind[i] = "other";
    else if (s.score !== null || near(i, "doctor", V.shortest)) kind[i] = "doctor";
  });
  const out: OtherVoice[] = [];
  let from = 0;
  let mine: Sound[] = [];
  const close = (to: number) => {
    if (mine.reduce((t, s) => t + length(s), 0) >= V.shortest) out.push({ start: from, end: to, first: mine[0].start, last: mine.at(-1)!.end });
    mine = [];
  };
  sounds.forEach((s, i) => {
    if (kind[i] === "doctor") {
      close(s.start);
      from = s.end;
    } else if (kind[i] === "other") mine.push(s);
  });
  close(duration);
  return out;
}

/** Raised when the rules change, so recordings already worked out are done again. */
export const SPEAKERS_VERSION = 2;

/** A soft stretch inside a longer sound: this far under the doctor's usual level (dB), for at least this long (seconds). */
const SOFT = { below: 9, least: 0.4, over: 0.3 };

/**
 * Where the soft beginning of a sound turns loud and where its soft end begins (seconds; null: none of 0.4 s or more):
 * someone off camera whose last words run straight into the doctor's, with no pause between (vaccines recording,
 * 86.3-87.3 s, before the doctor's "No."). Soft moments in the middle are the speaker's own. `levels`: dB every 10 ms.
 */
export function softEnds(s: Sound, levels: number[], usual: number): { from: number | null; to: number | null } {
  const part = levels.slice(Math.round(s.start * 100), Math.round(s.end * 100));
  const limit = usual - SOFT.below;
  /** Frames from the start until it is loud: more than a tenth of the next 0.3 s is. */
  const lead = (l: number[]) => {
    const n = Math.round(SOFT.over * 100);
    for (let i = 0; i < l.length; i++) if (l[i] > limit && l.slice(i, i + n).filter((x) => x > limit).length > n * 0.3) return i;
    return l.length;
  };
  const a = lead(part), b = lead([...part].reverse());
  if (a + b >= part.length) return { from: null, to: null };
  const at = (frames: number) => Math.round(s.start * 100 + frames) / 100;
  return { from: a >= SOFT.least * 100 ? at(a) : null, to: b >= SOFT.least * 100 ? at(part.length - b) : null };
}

/**
 * The stretches of a recording without its main speaker (the one heard most: the doctor), told by their voice. Null when
 * the model is missing, or no one speaks for enough of it to be the main speaker.
 */
export async function findOtherSpeakers(file: string, pauses: Pause[], levels: number[]): Promise<OtherVoice[] | null> {
  if (!speakerAvailable()) return null;
  const V = VOICE;
  const x = await samplesOf(file);
  const duration = x.length / RATE;
  const cut = (from: number, to: number) => x.subarray(Math.round(from * RATE), Math.round(to * RATE));
  const sounds = soundsBetween(pauses, duration);
  // Every stretch of speech as windows, to find the voice heard most.
  const windows: { at: number; voice: Float32Array }[] = [];
  for (let at = 0; at + V.window <= duration; at += V.hop) {
    const heard = sounds.reduce((s, q) => s + Math.max(0, Math.min(q.end, at + V.window) - Math.max(q.start, at)), 0);
    if (heard >= V.window * 0.6) windows.push({ at, voice: await voiceOf(cut(at, at + V.window)) });
  }
  if (windows.length < 4) return null;
  const middle = (list: Float32Array[]) => {
    const sum = new Float32Array(list[0].length);
    for (const v of list) v.forEach((y, i) => (sum[i] += y));
    return unit(sum);
  };
  let doctor = windows.map((w) => ({ w, n: windows.filter((q) => alike(w.voice, q.voice) > 0.45).length })).sort((a, b) => b.n - a.n)[0].w.voice;
  for (let k = 0; k < 4; k++) doctor = middle(windows.filter((w) => alike(w.voice, doctor) > 0.45).map((w) => w.voice));
  if (windows.filter((w) => alike(w.voice, doctor) > 0.45).length < windows.length * V.share) return null;

  const level = (s: Sound) => {
    const l = levels.slice(Math.round(s.start * 100), Math.max(Math.round(s.start * 100) + 1, Math.round(s.end * 100))).sort((a, b) => a - b);
    return l[Math.min(l.length - 1, Math.floor(l.length * 0.9))] ?? -100;
  };
  // The doctor's usual level: the middle one of their stretches.
  const own = windows.filter((w) => alike(w.voice, doctor) > 0.45).map((w) => level({ start: w.at, end: w.at + V.window })).sort((a, b) => a - b);
  const usual = own[Math.floor(own.length / 2)] ?? -100;
  const heard: Heard[] = [];
  for (const s of sounds) {
    /** `judged`: the sound whose voice counts for this part, when not its own. */
    const add = async (start: number, end: number, soft = false, judged: Sound = { start, end }) =>
      heard.push({ start, end, level: level({ start, end }), score: judged.end - judged.start >= V.shortest ? alike(await voiceOf(cut(judged.start, judged.end)), doctor) : null, ...(soft ? { soft } : {}) });
    const { from, to } = softEnds(s, levels, usual);
    const start = from ?? s.start, end = to ?? s.end;
    if (from !== null) await add(s.start, from, true);
    // The rest may still hold two people with no pause between them: split where the voice changes.
    const inside = windows.filter((w) => w.at >= start - 0.01 && w.at + V.window <= end + 0.01).map((w) => ({ at: w.at, other: alike(w.voice, doctor) < V.other }));
    const turns: number[] = [];
    inside.forEach((w, i) => {
      const prev = inside[i - 1];
      // A window is the other voice's only when nearly all of it is: the change is near that window's outer edge.
      const at = prev && w.other !== prev.other ? (w.other ? w.at + 0.15 : prev.at + V.window - 0.15) : null;
      if (at !== null && at > start + 0.3 && at < end - 0.3) turns.push(at);
    });
    if (turns.length) {
      const edges = [start, ...turns.sort((x, y) => x - y), end];
      for (let i = 1; i < edges.length; i++) await add(edges[i - 1], edges[i]);
    } else await add(start, end, false, s);
    if (to !== null) await add(to, s.end, true);
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return otherVoices(heard, usual, duration).map((o) => ({ start: r(o.start), end: r(o.end), first: r(o.first!), last: r(o.last!) }));
}
