import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { ffmpeg } from "@/lib/media/ffmpeg";

/** One spoken word with its time in the recording (seconds). */
export type Word = { text: string; start: number; end: number };

const ROOT = path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "whisper");

/** whisper.cpp program and model (tools/whisper, kept out of git); WHISPER_CLI / WHISPER_MODEL override them. */
export const WHISPER = {
  cli: process.env.WHISPER_CLI ?? path.join(ROOT, "bin", "Release", process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli"),
  model: process.env.WHISPER_MODEL ?? path.join(ROOT, "models", "ggml-small-q5_1.bin"),
  /** The doctors speak English; letting whisper guess the language made it hear Hindi and loop. */
  language: process.env.WHISPER_LANGUAGE ?? "en",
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

/** Transcribes a recording with whisper.cpp, entirely on this machine. Reports progress from 0 to 1. */
export async function transcribe(file: string, workDir: string, onProgress?: (fraction: number) => void): Promise<Word[]> {
  if (!whisperAvailable()) throw new Error("whisper.cpp is not installed (tools/whisper).");
  await mkdir(workDir, { recursive: true });
  const wav = path.join(workDir, "speech.wav");
  const out = path.join(workDir, "transcript");
  try {
    await ffmpeg(["-y", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
    await new Promise<void>((resolve, reject) => {
      const threads = String(Math.max(2, Math.min(10, availableParallelism() - 2)));
      const child = spawn(
        WHISPER.cli,
        ["-m", WHISPER.model, "-f", wav, "-l", WHISPER.language, "-t", threads, "-bs", "1", "-bo", "1", "-nfa", "-dtw", "small", "-ojf", "-of", out, "-np", "-pp", "--prompt", WHISPER.prompt],
        { windowsHide: true },
      );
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
    return parseWhisper(JSON.parse(await readFile(`${out}.json`, "utf8")));
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
