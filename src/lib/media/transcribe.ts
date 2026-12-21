import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { analyseAudio, speechPieces, type Pause } from "@/lib/media/audio";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import type { NativeLanguage } from "@/lib/subtitle-language";

/**
 * One spoken word with its time in the recording (seconds); `aligned`: its start was lined up with the sound (align.ts).
 * `translated`: an English word for speech in Hindi, its time shared out over the sentence, so near but not exact.
 * `lang`: written as spoken, in Hindi or Marathi (native.ts).
 */
/** `from`: the language a translated word was spoken in (Hindi when not given: the first translations were all Hindi). */
export type Word = { text: string; start: number; end: number; aligned?: boolean; translated?: boolean; from?: NativeLanguage; lang?: NativeLanguage };

/** What is spoken: English is written down; Hindi and Marathi (and either mixed with English) are written as English. */
export type Language = "en" | "hi" | "mr";
export const isLanguage = (v: unknown): v is Language => v === "en" || v === "hi" || v === "mr";
/** Not English as it was said: never lined up with the sound by the English aligner, nor tidied by its words. */
export const isTranslated = (words: Word[] | null | undefined) => !!words?.some((w) => w.translated || w.lang);

const ROOT = path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "whisper");

/** whisper.cpp program and model (tools/whisper, kept out of git); WHISPER_CLI / WHISPER_MODEL override them. */
export const WHISPER = {
  cli: process.env.WHISPER_CLI ?? path.join(ROOT, "bin", "Release", process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli"),
  model: process.env.WHISPER_MODEL ?? path.join(ROOT, "models", "ggml-small-q5_1.bin"),
  /**
   * "en" or "hi" for every recording; otherwise each recording's is found (detectLanguage). Whisper's own guess is not
   * used while transcribing: told English, it made words up over Hindi speech ("the vaccine, the vaccine…").
   */
  language: process.env.WHISPER_LANGUAGE ?? "auto",
  /**
   * Whisper writes tidy text and drops "um", "uh" and stumbles unless its prompt shows them; this one does, so the
   * filler and repeat cuts can find them. (On Shorts 2, a clean take, the words came out the same with and without.)
   */
  prompt: "Umm, uh, so the the patient, er, hmm, okay.",
};

export const whisperAvailable = () => existsSync(WHISPER.cli) && existsSync(WHISPER.model);

type Token = { text: string; offsets: { from: number; to: number }; t_dtw?: number };
type Segment = { offsets: { from: number; to: number }; tokens?: Token[] };

/**
 * Words from whisper.cpp's full JSON (-ojf). A token starting with a space starts a new word; others (", 'll, .")
 * join the word before. Word starts come from the DTW alignment when present (finer), else the token times.
 */
export function parseWhisper(json: { transcription?: Segment[] }): Word[] {
  const words: Word[] = [];
  for (const seg of json.transcription ?? []) {
    for (const t of seg.tokens ?? []) {
      if (/^\[_.*\]$/.test(t.text.trim()) || !t.text.trim()) continue;
      const at = t.t_dtw !== undefined && t.t_dtw >= 0 ? t.t_dtw / 100 : t.offsets.from / 1000;
      const end = t.offsets.to / 1000;
      const last = words.at(-1);
      if (last && !/^\s/.test(t.text)) {
        last.text += t.text;
        last.end = Math.max(last.end, end);
      } else words.push({ text: t.text.trim(), start: at, end: Math.max(at + 0.05, end) });
    }
  }
  // Notes whisper writes instead of words ("(speaking in foreign language)", "[Music]") are not speech.
  for (let i = 0; i < words.length; i++) {
    if (!/^[([]/.test(words[i].text)) continue;
    const j = words.findIndex((w, k) => k >= i && /[)\]][.,!?]?$/.test(w.text));
    if (j >= 0 && j - i < 8) {
      words.splice(i, j - i + 1);
      i--;
    }
  }
  // Times never run backwards, and a word ends by the time the next one starts.
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = words[i - 1];
    if (prev && w.start < prev.start) w.start = prev.start;
    const next = words[i + 1];
    if (next && w.end > next.start) w.end = Math.max(w.start + 0.02, next.start);
    w.start = Math.round(w.start * 1000) / 1000;
    w.end = Math.round(w.end * 1000) / 1000;
  }
  return words;
}

/**
 * Runs whisper.cpp on a 16 kHz mono WAV, writing `out`.json; progress from 0 to 1. `plain`: its default decoding
 * (beam search, falling back when unsure) and no prompt. On a stretch the usual pass skipped, the usual settings heard
 * nothing (or "(speaking in foreign language)") where plain ones heard every word (Eagle syndrome recording, 0:01–0:31).
 */
function runWhisper(wav: string, out: string, onProgress?: (fraction: number) => void, plain = false, language: Language = "en"): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const threads = String(Math.max(2, Math.min(10, availableParallelism() - 2)));
    const decode = plain ? [] : ["-bs", "1", "-bo", "1", "-nfa", "--prompt", WHISPER.prompt];
    const child = spawn(WHISPER.cli, ["-m", WHISPER.model, "-f", wav, "-l", language, ...(language === "en" ? [] : ["-tr"]), "-t", threads, ...decode, "-dtw", "small", "-ojf", "-of", out, "-np", "-pp"], { windowsHide: true });
    let log = "";
    const read = (d: Buffer) => {
      const s = d.toString();
      log = (log + s).slice(-4000);
      for (const m of s.matchAll(/progress\s*=\s*(\d+)%/g)) onProgress?.(Number(m[1]) / 100);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`whisper.cpp stopped (code ${code}): ${log.slice(-300)}`))));
  });
}

/** A stretch this long with no words is looked at again (seconds). */
export const WORD_GAP = 5;

/** Stretches of at least `min` seconds with no word: before the first, between words, after the last. */
export function wordGaps(words: Word[], duration: number, min = WORD_GAP): { from: number; to: number }[] {
  const gaps: { from: number; to: number }[] = [];
  let at = 0;
  for (const w of words) {
    if (w.start - at >= min) gaps.push({ from: at, to: w.start });
    at = Math.max(at, w.end);
  }
  if (duration - at >= min) gaps.push({ from: at, to: duration });
  return gaps;
}

/** Mean loudness of a stretch of a file, dB (volumedetect); −Infinity when it cannot be measured. */
function meanVolume(file: string, from: number, to: number, pre = ""): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostats", "-ss", from.toFixed(3), "-t", (to - from).toFixed(3), "-i", file, "-vn", "-af", `${pre}volumedetect`, "-f", "null", "-"], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-4000)));
    child.on("error", () => resolve(-Infinity));
    child.on("close", () => {
      const m = /mean_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(log);
      resolve(m && m[1] !== "-inf" ? Number(m[1]) : -Infinity);
    });
  });
}

/** Louder than this on average, a stretch has someone speaking in it (room tone is far quieter). */
const SPEECH_MEAN_DB = -40;

/**
 * Words in stretches whisper skipped (2026-12-14): on the whole file it can jump a whole 30 s window after a short
 * first sentence ("Start." then nothing until 0:31 on the Eagle syndrome recording), although every word is heard when
 * that stretch is transcribed on its own. Each gap given (or, without `gaps`, each WORD_GAP or longer with sound in
 * it) is transcribed on its own (0.3 s either side) and its words put in place. Gaps that are quiet are left alone, so
 * whisper is never asked to make words out of silence.
 */
export async function fillWordGaps(file: string, words: Word[], duration: number, workDir: string, gaps?: { from: number; to: number }[], pre = ""): Promise<Word[]> {
  // Nothing heard at all (no one speaking, or a test tone): nothing was skipped, and whisper is not asked again.
  if (!words.length) return words;
  const todo = gaps ?? wordGaps(words, duration);
  if (!todo.length || !whisperAvailable()) return words;
  await mkdir(workDir, { recursive: true });
  let all = words;
  try {
    for (const [k, g] of todo.entries()) {
      const from = Math.max(0, g.from - 0.3);
      const to = Math.min(duration, g.to + 0.3);
      if (to - from < 1.5 || (await meanVolume(file, from, to, pre)) < SPEECH_MEAN_DB) continue;
      const wav = path.join(workDir, `gap${k}.wav`);
      const out = path.join(workDir, `gap${k}`);
      await ffmpeg(["-y", "-ss", from.toFixed(3), "-t", (to - from).toFixed(3), "-i", file, "-vn", ...filter(pre), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
      await runWhisper(wav, out, undefined, true);
      const heard = parseWhisper(JSON.parse(await readFile(`${out}.json`, "utf8")))
        .map((w) => ({ ...w, start: Math.round((w.start + from) * 1000) / 1000, end: Math.round((w.end + from) * 1000) / 1000 }))
        .filter((w) => w.start >= g.from - 0.05 && w.end <= g.to + 0.3);
      if (heard.length) all = [...all.filter((w) => w.end <= g.from || w.start >= g.to), ...heard].sort((a, b) => a.start - b.start);
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  return all;
}

/** A filter chain ending in a comma as FFmpeg's option; nothing when empty. */
const filter = (pre: string) => (pre ? ["-af", pre.replace(/,$/, "")] : []);

/** A recording quieter than `under` LUFS is brought to `to` before whisper hears it: one at −32 was mostly misheard. */
const QUIET = { under: -24, to: -18, max: 24 };
const louder = (loudness: number) =>
  loudness < QUIET.under && loudness > -69 ? `volume=${Math.min(QUIET.max, QUIET.to - loudness).toFixed(1)}dB,alimiter=limit=0.9:level=false,` : "";

/** Parts of a recording the language is judged from, their length (seconds), and how sure each must be to count as Hindi. */
const LISTEN = { at: [0.06, 0.4, 0.7], length: 28, sure: 0.8 };

/**
 * The language of a 16 kHz WAV: Hindi when whisper is sure of it (80 %) in at least half of three stretches, else
 * English. Right on all 14 recordings it was tried on (2026-12-15): Indian-accented English was heard as English,
 * Hindi mixed with English medical words as Hindi. Urdu is how whisper sometimes names spoken Hindi.
 */
/** The language whisper hears in `length` seconds of a WAV from `at`, and how sure it is; null if it could not tell. */
async function heardIn(wav: string, at: number, length: number, part: string): Promise<{ lang: string; p: number } | null> {
  await ffmpeg(["-y", "-ss", at.toFixed(2), "-t", length.toFixed(2), "-i", wav, "-c:a", "pcm_s16le", part]);
  const log = await new Promise<string>((resolve) => {
    const child = spawn(WHISPER.cli, ["-m", WHISPER.model, "-f", part, "-l", "auto", "-dl"], { windowsHide: true });
    let s = "";
    child.stdout.on("data", (d: Buffer) => (s += d.toString()));
    child.stderr.on("data", (d: Buffer) => (s += d.toString()));
    child.on("error", () => resolve(""));
    child.on("close", () => resolve(s));
  });
  const m = /auto-detected language:\s*(\w+)\s*\(p\s*=\s*([\d.]+)\)/.exec(log);
  return m ? { lang: m[1], p: Number(m[2]) } : null;
}

/**
 * Hinglish (2026-12-18, the user's rule: it is translated into English too). A recording taken for English may still have
 * stretches in Hindi or Marathi: each piece of speech (at most 25 s, parted at pauses) is listened to on its own, and
 * those whisper is sure (80 %) are Hindi or Marathi are translated. 80 %: a piece of plain English was once heard as
 * Hindi at 77 %. Hindi mixed into an English sentence is heard as English and stays as transcribed.
 */
async function otherLanguagePieces(wav: string, pauses: Pause[], duration: number): Promise<{ pieces: { from: number; to: number }[]; language: Language }> {
  const pieces: { from: number; to: number }[] = [];
  let hindi = 0, marathi = 0;
  for (const [i, p] of speechPieces(pauses, duration).entries()) {
    if (p.to - p.from < 2) continue;
    const m = await heardIn(wav, p.from, p.to - p.from, `${wav}.piece${i}.wav`);
    if (!m || m.p < LISTEN.sure || !["hi", "ur", "mr"].includes(m.lang)) continue;
    pieces.push(p);
    if (m.lang === "mr") marathi++;
    else hindi++;
  }
  return { pieces, language: marathi > hindi ? "mr" : "hi" };
}

async function detectLanguage(wav: string, duration: number): Promise<Language> {
  const starts = duration < LISTEN.length * 1.5 ? [0] : LISTEN.at.map((s) => Math.min(duration * s, duration - LISTEN.length));
  let hindi = 0;
  let marathi = 0;
  for (const [i, at] of starts.entries()) {
    const m = await heardIn(wav, at, LISTEN.length, `${wav}.${i}.wav`);
    if (m && (m.lang === "hi" || m.lang === "ur") && m.p >= LISTEN.sure) hindi++;
    // Marathi (2026-12-18): heard as Marathi, or as Hindi but less sure; it is written as English the same way.
    if (m && m.lang === "mr" && m.p >= 0.5) marathi++;
  }
  if ((hindi + marathi) * 2 < starts.length) return "en";
  return marathi > hindi ? "mr" : "hi";
}

/**
 * Words of a translation: whisper times its sentences, not its words, so each sentence's words share the time someone
 * is heard speaking in it (the pauses left out), by their length.
 */
export function translatedWords(json: { transcription?: (Segment & { text?: string })[] }, pauses: Pause[], spokenIn: NativeLanguage = "hi"): Word[] {
  const words: Word[] = [];
  for (const seg of json.transcription ?? []) {
    const texts = (seg.text ?? "").replace(/[([][^)\]]*[)\]]/g, " ").trim().split(/\s+/).filter(Boolean);
    const from = Math.max(seg.offsets.from / 1000, words.at(-1)?.end ?? 0);
    const to = seg.offsets.to / 1000;
    if (!texts.length || to - from < 0.1) continue;
    // The stretches with sound in them.
    let spoken: { start: number; end: number }[] = [];
    let at = from;
    for (const p of pauses) {
      if (p.end <= from || p.start >= to) continue;
      if (p.start > at) spoken.push({ start: at, end: p.start });
      at = Math.max(at, p.end);
    }
    if (at < to) spoken.push({ start: at, end: to });
    spoken = spoken.filter((s) => s.end - s.start > 0.05);
    if (!spoken.length) spoken = [{ start: from, end: to }];
    const total = spoken.reduce((s, x) => s + x.end - x.start, 0);
    /** The recording's time after `t` seconds of speech; `end`: the end of a stretch rather than the start of the next. */
    const when = (t: number, end: boolean) => {
      for (const s of spoken) {
        const d = s.end - s.start;
        if (end ? t <= d + 1e-9 : t < d - 1e-9) return s.start + t;
        t -= d;
      }
      return spoken.at(-1)!.end;
    };
    const weight = texts.map((t) => t.length + 1);
    const sum = weight.reduce((a, b) => a + b, 0);
    let used = 0;
    texts.forEach((text, i) => {
      const start = when((total * used) / sum, false);
      used += weight[i];
      // Never on into a later stretch: a click after the last word would leave it up over the silence before it.
      const stretch = spoken.find((s) => start >= s.start - 1e-6 && start < s.end);
      const end = Math.min(when((total * used) / sum, true), stretch?.end ?? Infinity);
      words.push({ text, start: Math.round(start * 1000) / 1000, end: Math.round(Math.max(start + 0.05, end) * 1000) / 1000, translated: true, ...(spokenIn !== "hi" ? { from: spokenIn } : {}) });
    });
  }
  return words;
}

/** One or two words written for a stretch this long (seconds) are whisper's guess at a murmur ("Thank you." for 17 s). */
const GUESS = { words: 2, over: 6 };

/**
 * Speech in another language written in English, in pieces of at most 25 s parted at pauses (2026-12-16): given whole, a
 * Hindi recording lost its last two sentences, and the words' times drifted by seconds.
 */
async function translate(wav: string, out: string, pauses: Pause[], duration: number, language: Language, onProgress?: (fraction: number) => void, only?: { from: number; to: number }[]): Promise<Word[]> {
  const pieces = only ?? speechPieces(pauses, duration);
  const transcription: (Segment & { text?: string })[] = [];
  for (const [i, p] of pieces.entries()) {
    const part = `${out}-${i}`;
    await ffmpeg(["-y", "-ss", p.from.toFixed(3), "-t", (p.to - p.from).toFixed(3), "-i", wav, "-c:a", "pcm_s16le", `${part}.wav`]);
    await runWhisper(`${part}.wav`, part, (f) => onProgress?.((i + f) / pieces.length), true, language);
    const json = JSON.parse(await readFile(`${part}.json`, "utf8")) as { transcription?: (Segment & { text?: string })[] };
    for (const s of json.transcription ?? []) {
      const from = p.from * 1000 + s.offsets.from;
      const to = Math.min(p.from * 1000 + s.offsets.to, p.to * 1000);
      if ((s.text ?? "").trim().split(/\s+/).length <= GUESS.words && to - from > GUESS.over * 1000) continue;
      transcription.push({ ...s, offsets: { from, to } });
    }
    onProgress?.((i + 1) / pieces.length);
  }
  return translatedWords({ transcription }, pauses, language === "mr" ? "mr" : "hi");
}

/**
 * Transcribes a recording with whisper.cpp, entirely on this machine. Reports progress from 0 to 1. Speech in Hindi is
 * written as English (whisper's own translation). `language`: what is spoken, when known; else it is found.
 */
export async function transcribe(file: string, workDir: string, onProgress?: (fraction: number) => void, language?: Language | null): Promise<Word[]> {
  if (!whisperAvailable()) throw new Error("whisper.cpp is not installed (tools/whisper).");
  await mkdir(workDir, { recursive: true });
  const wav = path.join(workDir, "speech.wav");
  const out = path.join(workDir, "transcript");
  let words: Word[];
  let duration: number;
  let pre = "";
  let mixed: { pieces: { from: number; to: number }[]; words: Word[] } | null = null;
  try {
    const audio = await analyseAudio(file);
    pre = louder(audio.loudness);
    await ffmpeg(["-y", "-i", file, "-vn", ...filter(pre), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
    duration = (await stat(wav)).size / (16000 * 2);
    const spoken = language ?? (isLanguage(WHISPER.language) ? WHISPER.language : await detectLanguage(wav, duration));
    if (spoken !== "en") return await translate(wav, out, audio.pauses, duration, spoken, onProgress);
    await runWhisper(wav, out, onProgress);
    words = parseWhisper(JSON.parse(await readFile(`${out}.json`, "utf8")));
    // Found to be English (not said so by the editor): its stretches in Hindi or Marathi are translated (Hinglish).
    if (!language) {
      const other = await otherLanguagePieces(wav, audio.pauses, duration);
      if (other.pieces.length) mixed = { pieces: other.pieces, words: await translate(wav, `${out}-mixed`, audio.pauses, duration, other.language, undefined, other.pieces) };
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  // Stretches whisper skipped, with sound in them: transcribed on their own.
  const english = await fillWordGaps(file, words, duration, `${workDir}-gaps`, undefined, pre);
  const heard = mixed ? withTranslatedPieces(english, mixed.pieces, mixed.words) : english;
  if (language === "en") return heard;
  // Hindi sentences whisper wrote in English letters ("100% nahi hota hai."): translated too.
  const spans = hinglishSpans(heard);
  return spans.length ? withTranslatedPieces(heard, spans, await translateStretches(file, spans, `${workDir}-hinglish`)) : heard;
}

/**
 * Words of Hindi as whisper writes it in English letters (Hinglish). Only words that are not also English ("to", "me",
 * "main", "the", "par" are left out), so an English sentence never has more than a stray one.
 */
const HINDI_WORDS = new Set(
  ("kya kyun kyon kaise kaisa kaisi kab kaun kitna kitne kitni hai hain tha thi the_ ho hota hoti hote hua hui hue " +
    "jata jati jate jaata jaati jaate jayega jayegi ki ka ke ko se mein mai mujhe humko hum hamara hamare hamari aap aapko apna apne apni " +
    "ye yeh woh wo vo unko unka unke usko uska uske isko iska iske isme usme nahi nahin na aur bhi toh tho lekin magar agar " +
    "matlab yaani baat sach jhooth sahi galat bahut zyada jyada thoda thodi accha acha achha theek thik thiq chahiye " +
    "sakta sakte sakti raha rahe rahi gaya gaye gayi diya diye liya liye karna karne karte karti kar kiya kiye wala wale wali " +
    "ji haan kuch sab sabhi pehle baad abhi phir fir jab tab yahan wahan kahan koi kisi kyunki isliye bilkul zaroor zaruri")
    .split(" ")
    .filter((w) => !w.endsWith("_")),
);

/**
 * Sentences of an English transcript that are Hindi in English letters (2026-12-18: "Sir, kya ye baat sach hai ki marriage
 * ya pregnancy se endometriosis thik ho jata hai?" went into the subtitles as it was): at least two Hindi words making up
 * a quarter of the sentence. Neighbouring ones are joined. Returns their stretches of the recording (seconds).
 */
export function hinglishSpans(words: Word[]): { from: number; to: number }[] {
  const sentences: Word[][] = [];
  let cur: Word[] = [];
  words.forEach((w, i) => {
    if (w.translated || w.lang) {
      if (cur.length) sentences.push(cur);
      cur = [];
      return;
    }
    cur.push(w);
    const next = words[i + 1];
    if (/[.?!]$/.test(w.text.trim()) || !next || next.start - w.end >= 1.5) {
      sentences.push(cur);
      cur = [];
    }
  });
  if (cur.length) sentences.push(cur);
  const hindi = sentences.filter((ws) => {
    const tokens = ws.map((w) => w.text.toLowerCase().replace(/[^a-z]/g, "")).filter(Boolean);
    const hits = tokens.filter((t) => HINDI_WORDS.has(t)).length;
    return hits >= 2 && hits * 4 >= tokens.length;
  });
  const spans: { from: number; to: number; last: Word }[] = [];
  for (const ws of hindi) {
    const prev = spans.at(-1);
    const first = ws[0], last = ws.at(-1)!;
    const between = prev ? words.slice(words.indexOf(prev.last) + 1, words.indexOf(first)) : [];
    if (prev && !between.length) {
      prev.to = last.end;
      prev.last = last;
    } else spans.push({ from: first.start, to: last.end, last });
  }
  // A little of the sound either side, never into the words around it.
  return spans.map((sp) => {
    const i = words.indexOf(sp.last);
    const before = [...words].reverse().find((w) => w.end <= sp.from + 1e-6 && words.indexOf(w) < i);
    const after = words[i + 1];
    return { from: Math.max(before ? before.end : 0, sp.from - 0.2), to: Math.min(after ? after.start : Infinity, sp.to + 0.3) };
  });
}

/** Stretches of a recording (seconds) translated into English from Hindi, on this computer. */
export async function translateStretches(file: string, spans: { from: number; to: number }[], workDir: string): Promise<Word[]> {
  await mkdir(workDir, { recursive: true });
  try {
    const audio = await analyseAudio(file);
    const wav = path.join(workDir, "speech.wav");
    await ffmpeg(["-y", "-i", file, "-vn", ...filter(louder(audio.loudness)), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
    const duration = (await stat(wav)).size / (16000 * 2);
    return await translate(wav, path.join(workDir, "t"), audio.pauses, duration, "hi", undefined, spans);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

/** English words, with those in `pieces` replaced by the pieces' translation. */
export function withTranslatedPieces(english: Word[], pieces: { from: number; to: number }[], translated: Word[]): Word[] {
  const inside = (w: Word) => pieces.some((p) => (w.start + w.end) / 2 >= p.from && (w.start + w.end) / 2 < p.to);
  return [...english.filter((w) => !inside(w)), ...translated].sort((a, b) => a.start - b.start);
}
