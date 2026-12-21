import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FFMPEG } from "@/lib/media/ffmpeg";
import type { Word } from "@/lib/media/transcribe";

/**
 * Exact word starts. whisper.cpp's word times are 0.1–0.3 s off either way (on the BG cut sample: "patients" said at
 * 14.76 s, whisper 15.04; "early" at 16.56, whisper 16.78), too loose for captions that must come in as each word is
 * said. Whisper's words are lined up with the sound by forced alignment: wav2vec2 (base, 960 h of English, ONNX)
 * gives what letter is heard every 20 ms, and the best path through the known letters (CTC, Viterbi) says where each
 * word starts, to about a frame. Runs on this computer; the model is in tools/align (kept out of git).
 */
const ROOT = path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "align");
export const ALIGN_MODEL = process.env.ALIGN_MODEL ?? path.join(ROOT, "model_quantized.onnx");
export const alignAvailable = () => existsSync(ALIGN_MODEL) && existsSync(path.join(path.dirname(ALIGN_MODEL), "vocab.json"));

const RATE = 16000;
/** The model's output step: one set of letter scores every 20 ms. */
const STEP = 0.02;
/** Words lined up per pass, with this many words of context either side (lined up too, not kept). */
const CHUNK = 40;
const CONTEXT = 3;
/** Sound taken beyond the first and last context words' whisper times. */
const MARGIN = 0.6;
/** An aligned start this far from whisper's is a mistake; whisper's is kept. */
const TRUST = { earlier: 0.6, later: 0.4 };

type Ort = typeof import("onnxruntime-node");
type Session = import("onnxruntime-node").InferenceSession;
let session: Promise<{ ort: Ort; s: Session; vocab: Record<string, number> }> | null = null;

function model() {
  session ??= (async () => {
    const ort = await import("onnxruntime-node");
    const vocab = JSON.parse(readFileSync(path.join(path.dirname(ALIGN_MODEL), "vocab.json"), "utf8")) as Record<string, number>;
    const s = await ort.InferenceSession.create(ALIGN_MODEL, { executionProviders: ["cpu"], logSeverityLevel: 3 });
    return { ort, s, vocab };
  })();
  session.catch(() => (session = null));
  return session;
}

/** Unloads the model (its threads otherwise keep a test worker alive). */
export async function releaseAlignModel() {
  const s = session;
  session = null;
  if (s) await (await s.catch(() => null))?.s.release();
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** A whole number as it is said ("120" → "one hundred twenty"); years such as 2024 as "twenty twenty four". */
export function numberWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
  if (n >= 1900 && n < 2100 && n % 100 !== 0) return `${numberWords(Math.floor(n / 100))} ${n % 100 < 10 ? `oh ${ONES[n % 100]}` : numberWords(n % 100)}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ""}`;
  if (n < 1_000_000) return `${numberWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numberWords(n % 1000)}` : ""}`;
  return String(n);
}

/** A word's letters as the model writes them (A–Z and '), numbers spelled out; "" when nothing can be lined up. */
export function spoken(text: string): string {
  const t = text
    .replace(/%/g, " percent")
    .replace(/(\d+)\.(\d+)/g, (_, a: string, b: string) => `${numberWords(Number(a))} point ${[...b].map((d) => ONES[Number(d)]).join(" ")}`)
    .replace(/\d+/g, (d) => (d.length > 7 ? [...d].map((x) => ONES[Number(x)]).join(" ") : numberWords(Number(d))))
    .replace(/[’`]/g, "'")
    .toUpperCase()
    .replace(/[^A-Z' ]+/g, " ")
    .trim()
    .replace(/\s+/g, "|");
  return t.replace(/^'+|'+$/g, "");
}

/** The recording's sound, 16 kHz mono. */
function readSound(file: string): Promise<Int16Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { windowsHide: true });
    const parts: Buffer[] = [];
    let log = "";
    child.stdout.on("data", (d: Buffer) => parts.push(d));
    child.stderr.on("data", (d: Buffer) => (log = (log + d).slice(-500)));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`Could not read the sound: ${log.trim()}`));
      const all = Buffer.concat(parts);
      resolve(new Int16Array(all.buffer, all.byteOffset, Math.floor(all.length / 2)));
    });
  });
}

/**
 * CTC forced alignment: the first frame of each token on the best path through `tokens` (with blanks between them),
 * given log letter scores `lp` (frames × vocabulary). Null when the letters cannot fit the frames.
 */
export function forcedAlign(lp: Float32Array, frames: number, vocabSize: number, tokens: number[], blank = 0): number[] | null {
  const L = tokens.length;
  const S = 2 * L + 1;
  if (!L || frames < L) return null;
  const NEG = -1e30;
  const score = new Float64Array(S).fill(NEG);
  const from = new Uint8Array(frames * S); // 0: stay, 1: from s-1, 2: from s-2
  const label = (s: number) => (s % 2 === 0 ? blank : tokens[(s - 1) >> 1]);
  score[0] = lp[label(0)];
  score[1] = lp[label(1)];
  const prev = new Float64Array(S);
  for (let t = 1; t < frames; t++) {
    prev.set(score);
    const row = t * vocabSize;
    // Only states still reachable from the start and able to reach the end in time.
    const lo = Math.max(0, S - 2 * (frames - t));
    const hi = Math.min(S - 1, 2 * t + 1);
    for (let s = 0; s < S; s++) {
      if (s < lo || s > hi) {
        score[s] = NEG;
        continue;
      }
      let best = prev[s], how = 0;
      if (s >= 1 && prev[s - 1] > best) [best, how] = [prev[s - 1], 1];
      if (s >= 2 && s % 2 === 1 && tokens[(s - 1) >> 1] !== tokens[(s - 3) >> 1] && prev[s - 2] > best) [best, how] = [prev[s - 2], 2];
      score[s] = best + lp[row + label(s)];
      from[t * S + s] = how;
    }
  }
  let s = score[S - 1] >= score[S - 2] ? S - 1 : S - 2;
  if (score[s] <= NEG / 2) return null;
  const first = new Array<number>(L).fill(-1);
  for (let t = frames - 1; t >= 0; t--) {
    if (s % 2 === 1) first[(s - 1) >> 1] = t;
    if (t === 0) break;
    const how = from[t * S + s];
    s -= how;
  }
  return first.some((f) => f < 0) ? null : first;
}

/** Log-softmax of each frame's scores, in place. */
function logSoftmax(x: Float32Array, frames: number, v: number) {
  for (let t = 0; t < frames; t++) {
    const o = t * v;
    let max = -Infinity;
    for (let k = 0; k < v; k++) max = Math.max(max, x[o + k]);
    let sum = 0;
    for (let k = 0; k < v; k++) sum += Math.exp(x[o + k] - max);
    const lse = max + Math.log(sum);
    for (let k = 0; k < v; k++) x[o + k] -= lse;
  }
}

/**
 * Whisper's words with their starts moved to where each is heard. Ends stay whisper's (the pause and filler cuts are
 * tuned to them), except that a word never ends after the next one starts. Words that cannot be lined up (no letters,
 * or a start too far from whisper's) keep whisper's times.
 */
export async function alignWords(file: string, words: Word[]): Promise<Word[]> {
  if (!words.length || !alignAvailable()) return words;
  // A translation's words are not the ones said: only the others are lined up (Hinglish sentences in English, 2026-12-18).
  const asSaid = (w: Word) => !w.translated && !w.lang;
  if (!words.every(asSaid)) {
    const plain = words.filter(asSaid);
    if (!plain.length) return words;
    const lined = await alignWords(file, plain);
    let k = 0;
    return words.map((w) => (asSaid(w) ? lined[k++] : w));
  }
  const { ort, s, vocab } = await model();
  const sound = await readSound(file);
  const out = words.map((w) => ({ ...w }));
  const letters = words.map((w) => spoken(w.text));
  for (let c = 0; c < words.length; c += CHUNK) {
    const a = Math.max(0, c - CONTEXT);
    const b = Math.min(words.length, c + CHUNK + CONTEXT);
    const t0 = Math.max(0, Math.min(...words.slice(a, b).map((w) => w.start)) - MARGIN);
    const t1 = Math.min(sound.length / RATE, Math.max(...words.slice(a, b).map((w) => w.end)) + MARGIN);
    const n = Math.floor((t1 - t0) * RATE);
    if (n < RATE * 0.2) continue;
    // The model expects zero-mean, unit-variance sound.
    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[i] = (sound[Math.floor(t0 * RATE) + i] ?? 0) / 32768;
    mean /= n;
    let v = 0;
    for (let i = 0; i < n; i++) v += (x[i] - mean) ** 2;
    const sd = Math.sqrt(v / n + 1e-7);
    for (let i = 0; i < n; i++) x[i] = (x[i] - mean) / sd;
    const res = await s.run({ input_values: new ort.Tensor("float32", x, [1, n]) });
    const logits = res.logits;
    const [, frames, size] = logits.dims as number[];
    const lp = Float32Array.from(logits.data as Float32Array);
    logSoftmax(lp, frames, size);
    // The letters of the words in this pass, "|" between words; which token starts each word.
    const tokens: number[] = [];
    const startToken = new Map<number, number>();
    for (let i = a; i < b; i++) {
      if (!letters[i]) continue;
      if (tokens.length) tokens.push(vocab["|"]);
      startToken.set(i, tokens.length);
      for (const ch of letters[i]) tokens.push(ch === "|" ? vocab["|"] : (vocab[ch] ?? vocab["<unk>"]));
    }
    const first = forcedAlign(lp, frames, size, tokens, vocab["<pad>"]);
    if (!first) continue;
    // A pass's whole span is measured against its own sound, so frame f is t0 + f·(t1−t0)/frames.
    const per = (t1 - t0) / frames || STEP;
    for (let i = c; i < Math.min(words.length, c + CHUNK); i++) {
      const k = startToken.get(i);
      if (k === undefined) continue;
      const at = Math.round((t0 + first[k] * per) * 1000) / 1000;
      if (at < words[i].start - TRUST.earlier || at > words[i].start + TRUST.later) continue;
      out[i].start = at;
    }
  }
  // Times never run backwards; a word ends after it starts and by the time the next one starts.
  for (let i = 0; i < out.length; i++) {
    const w = out[i];
    w.aligned = true;
    const prev = out[i - 1];
    if (prev && w.start < prev.start) w.start = prev.start;
    if (prev && prev.end > w.start) prev.end = Math.max(prev.start + 0.02, w.start);
    if (w.end < w.start + 0.05) w.end = Math.round((w.start + 0.05) * 1000) / 1000;
  }
  return out;
}
