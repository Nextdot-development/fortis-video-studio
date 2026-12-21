import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { languageName, type NativeLanguage } from "@/lib/subtitle-language";
import { analyseAudio, PIECE, speechPieces, type Pause } from "./audio";
import { ffmpeg, ffmpegOutput } from "./ffmpeg";
import { parseWhisper, WHISPER, wordGaps, type Word } from "./transcribe";

/**
 * Speech written in its own language, for subtitles in Hindi or Marathi (2026-12-16), on this computer. Tried on the
 * studio's recordings and on public Marathi speech: Whisper large-v3-turbo writes Hindi well, English words kept in
 * English, but Marathi badly; Meta's Omnilingual ASR (1B, CTC) writes Marathi well, without punctuation and with English
 * words in Marathi letters. Both models are kept out of git (tools/whisper/models, tools/omni).
 */
export const HINDI_MODEL = process.env.WHISPER_LARGE_MODEL ?? path.join(path.dirname(WHISPER.model), "ggml-large-v3-turbo-q5_0.bin");
const OMNI = process.env.OMNI_MODEL_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "omni");
export const nativeAvailable = (l: NativeLanguage) => (l === "hi" ? existsSync(WHISPER.cli) && existsSync(HINDI_MODEL) : existsSync(path.join(OMNI, "model.int8.onnx")) && existsSync(path.join(OMNI, "tokens.txt")));

/** The words said in a recording, in `language`, each with its time. Reports progress from 0 to 1. */
export async function transcribeNative(file: string, workDir: string, language: NativeLanguage, onProgress?: (fraction: number) => void): Promise<Word[]> {
  if (!nativeAvailable(language)) throw new Error(`The ${languageName(language)} speech model is missing (${language === "hi" ? "tools/whisper/models" : "tools/omni"}).`);
  const audio = await analyseAudio(file);
  const words = language === "hi" ? await hindi(file, workDir, audio.pauses, audio.levels.length / 100, onProgress) : await marathi(file, audio.pauses, onProgress);
  return words.map((w) => ({ ...w, lang: language }));
}

/** Whisper on several short WAVs, its model read once; each one's words, timed from its own start. */
async function whisperPieces(files: string[], onDone?: (n: number) => void): Promise<Word[][]> {
  await new Promise<void>((resolve, reject) => {
    const threads = String(Math.max(2, Math.min(10, availableParallelism() - 2)));
    const args = ["-m", HINDI_MODEL, "-l", "hi", "-t", threads, "-nfa", "-mc", "0", "-dtw", "large.v3.turbo", "-ojf", "-np", ...files.flatMap((f) => ["-f", f])];
    const child = spawn(WHISPER.cli, args, { windowsHide: true });
    let log = "";
    child.stdout.on("data", () => {});
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-2000)));
    const watch = setInterval(() => onDone?.(files.filter((f) => existsSync(`${f}.json`)).length), 1000);
    child.on("error", reject);
    child.on("close", (code) => (clearInterval(watch), code === 0 ? resolve() : reject(new Error(`whisper.cpp stopped (code ${code}): ${log.slice(-300)}`))));
  });
  return Promise.all(
    files.map(async (f) => {
      // A token may hold part of a letter's bytes: joined as bytes, then read as text.
      const words = parseWhisper(JSON.parse(await readFile(`${f}.json`, "latin1")));
      return words.map((w) => ({ ...w, text: Buffer.from(w.text, "latin1").toString("utf8").replace(/\uFFFD/g, "").trim() })).filter((w) => /[\p{L}\p{N}]/u.test(w.text));
    }),
  );
}

/** Loudness evened out along the recording, so soft speech beside loud is heard as well. */
const LEVEL = "loudnorm=I=-16:TP=-1.5";

/** Longest a word is taken to last (seconds): whisper gives the last word before a stretch it left out all of it. */
const LONGEST_WORD = 1.2;

/**
 * A phrase of one to four words said four times or more in a row is the model stuck ("पेशेंट्स को पेशेंट्स को…"), not speech:
 * the words without those phrases. `once`: one of each is kept (nothing better was heard there).
 */
export function unstuck(words: Word[], once = false): Word[] {
  const out: Word[] = [];
  const bare = (w: Word) => w.text.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  for (let i = 0; i < words.length; ) {
    let n = 0, times = 1;
    for (let k = 1; k <= 4 && !n; k++) {
      times = 1;
      while (words.slice(i, i + k).every((w, j) => words[i + times * k + j] && bare(words[i + times * k + j]) === bare(w))) times++;
      if (times >= 4) n = k;
    }
    if (n && once) out.push(...words.slice(i, i + n));
    if (!n) out.push(words[i]);
    i += n ? n * times : 1;
  }
  return out;
}

/** Stretches without a word in which someone speaks for this long at least (seconds) are heard again on their own. */
const MISSED = { gap: 3, speech: 2 };

/**
 * In short pieces: on a whole recording the model jumped stretches of 15 to 25 s and made words up (vaccines recording,
 * 4-30 s); on 25 s pieces parted at pauses it heard everything. What it still leaves out is given to it once more.
 */
async function hindi(file: string, workDir: string, pauses: Pause[], duration: number, onProgress?: (fraction: number) => void): Promise<Word[]> {
  await mkdir(workDir, { recursive: true });
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const listen = async (pieces: { from: number; to: number }[], name: string, report?: (f: number) => void) => {
    const files = pieces.map((_, i) => path.join(workDir, `${name}${i}.wav`));
    for (const [i, p] of pieces.entries())
      await ffmpeg(["-y", "-ss", p.from.toFixed(3), "-t", (p.to - p.from).toFixed(3), "-i", file, "-vn", "-af", LEVEL, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", files[i]]);
    const heard = files.length ? await whisperPieces(files, (n) => report?.(n / files.length)) : [];
    return heard.flatMap((words, i) => words.map((w) => ({ ...w, start: r(w.start + pieces[i].from), end: r(Math.min(w.end + pieces[i].from, w.start + pieces[i].from + LONGEST_WORD, pieces[i].to)) })).filter((w) => w.start < pieces[i].to));
  };
  try {
    const words = unstuck(await listen(speechPieces(pauses, duration), "piece", (f) => onProgress?.(f * 0.85)));
    const spoken = (a: number, b: number) => b - a - pauses.reduce((t, p) => t + Math.max(0, Math.min(b, p.end) - Math.max(a, p.start)), 0);
    const missed = wordGaps(words, duration, MISSED.gap).filter((g) => spoken(g.from, g.to) >= MISSED.speech).flatMap((g) => {
      const n = Math.ceil((g.to - g.from) / PIECE);
      return Array.from({ length: n }, (_, i) => ({ from: g.from + ((g.to - g.from) * i) / n, to: g.from + ((g.to - g.from) * (i + 1)) / n }));
    });
    const more = unstuck(await listen(missed, "missed"), true);
    return [...words, ...more].sort((a, b) => a.start - b.start).map((w, i, all) => ({ ...w, end: Math.max(w.start + 0.05, Math.min(w.end, all[i + 1]?.start ?? Infinity)) }));
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

const RATE = 16000;
/** The Marathi model writes one set of letters every 20 ms. */
const STEP = 0.02;

/** The most likely letters (CTC) as words with their times; `offset`: where the piece starts. */
export function ctcWords(best: number[], tokens: string[], offset: number): Word[] {
  const words: Word[] = [];
  let open = false;
  let prev = 0;
  best.forEach((id, i) => {
    if (id === prev || id < 4) {
      prev = id;
      return;
    }
    prev = id;
    const t = offset + i * STEP;
    // A token may be a space, a letter or a syllable, or hold a space inside.
    (tokens[id] ?? "").split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s/.test(part)) open = false;
      else if (open) {
        const w = words.at(-1)!;
        w.text += part;
        w.end = t + 0.1;
      } else {
        words.push({ text: part, start: t, end: t + 0.1 });
        open = true;
      }
    });
  });
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return words.filter((w) => /[\p{L}\p{N}]/u.test(w.text)).map((w, i, all) => ({ text: w.text, start: r(w.start), end: r(Math.max(w.start + 0.05, Math.min(w.end, all[i + 1]?.start ?? Infinity))) }));
}

async function marathi(file: string, pauses: Pause[], onProgress?: (fraction: number) => void): Promise<Word[]> {
  const b = await ffmpegOutput(["-i", file, "-vn", "-af", LEVEL, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
  const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + Math.floor(b.length / 4) * 4));
  const tokens = readFileSync(path.join(OMNI, "tokens.txt"), "utf8").split("\n").filter(Boolean).map((l) => l.slice(0, l.lastIndexOf(" ")));
  const ort = await import("onnxruntime-node");
  // A gigabyte of memory: loaded for this recording only.
  const s = await ort.InferenceSession.create(path.join(OMNI, "model.int8.onnx"), { executionProviders: ["cpu"], logSeverityLevel: 3 });
  try {
    const pieces = speechPieces(pauses, x.length / RATE);
    const words: Word[] = [];
    for (const [i, p] of pieces.entries()) {
      const part = x.slice(Math.round(p.from * RATE), Math.round(p.to * RATE));
      if (part.length < RATE * 0.2) continue;
      // As the model was trained: each piece with no offset and an even loudness.
      const mean = part.reduce((a, v) => a + v, 0) / part.length;
      const spread = Math.sqrt(part.reduce((a, v) => a + (v - mean) ** 2, 0) / part.length + 1e-7);
      const o = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", part.map((v) => (v - mean) / spread), [1, part.length]) }))[s.outputNames[0]];
      const [, T, V] = o.dims;
      const scores = o.data as Float32Array;
      const best = Array.from({ length: T }, (_, t) => {
        let k = 0;
        for (let v = 1; v < V; v++) if (scores[t * V + v] > scores[t * V + k]) k = v;
        return k;
      });
      words.push(...ctcWords(best, tokens, p.from));
      onProgress?.((i + 1) / pieces.length);
    }
    return words;
  } finally {
    await s.release();
  }
}
