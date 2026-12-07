import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { FFMPEG, ffmpeg } from "./ffmpeg";
import { dir } from "@/lib/storage";

/**
 * DeepFilterNet (github.com/Rikorose/DeepFilterNet), its ready-made program in tools/deepfilter, kept out of git;
 * DEEPFILTER_CLI overrides it. It takes background noise out of speech without the robotic sound FFmpeg's
 * spectral filter (afftdn) left.
 */
export const DEEPFILTER =
  process.env.DEEPFILTER_CLI ?? path.join(/* turbopackIgnore: true */ process.cwd(), "tools", "deepfilter", process.platform === "win32" ? "deep-filter.exe" : "deep-filter");
export const deepFilterAvailable = () => existsSync(DEEPFILTER);

/**
 * How far background noise is lowered (dB). Not all the way: the cleaned voice is mixed with a little of the
 * original, which keeps it natural. Measured on a real recording: room noise −49 → −64 dB, voice −1.4 dB.
 */
export const NOISE_REDUCTION_DB = 24;

export { VOICE_TARGET_LUFS } from "./voice-target";
/** The limiter's ceiling (dBFS, see film.ts LIMIT) and the most it may take off the loudest peak (dB). */
const PEAK_CEILING = -1.5;
const LIMITER_WORK_DB = 3;
const MIN_GAIN = -12;
const MAX_GAIN = 24;

/**
 * The voice at its gain, with low rumble taken out. No compressor: measured on a real recording brought to
 * −14 LUFS, one made the peaks stand further out over the speech (14.5 → 15.2–17.2 dB), so it bought no room.
 * The film's look-ahead limiter takes the few loudest peaks down (at most LIMITER_WORK_DB, see voiceLevel).
 */
export const voiceChain = (gainDb: number, pre = "") => `${pre}highpass=f=70,volume=${gainDb.toFixed(2)}dB`;

/**
 * The editor's clarity, tone and pitch as filters (each ending in a comma), empty when all are at 0.
 * - Pitch: Rubber Band with the formants kept, so the voice moves up or down without a chipmunk or giant sound,
 *   and its length stays the same (in step with the lips, measured within 10 ms).
 * - Enhance: a little boxiness (250 Hz) out, presence (3.2 kHz) and air (10 kHz) up.
 * - Tone: softer takes the top down and warms the low middle; brighter lifts the top.
 * Sharp "s" sounds are kept down whenever the top is lifted.
 */
export function voiceTone(s: { enhance?: number; tone?: number; pitch?: number }): string {
  const num = (v: number | undefined, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v! : 0));
  const k = num(s.enhance, 0, 1), t = num(s.tone, -1, 1), p = num(s.pitch, -3, 3);
  const d = (v: number) => v.toFixed(2);
  const f: string[] = [];
  if (Math.abs(p) >= 0.05) f.push(`rubberband=pitch=${(2 ** (p / 12)).toFixed(4)}:formant=preserved:pitchq=quality`);
  if (k >= 0.01) f.push(`equalizer=f=250:t=q:w=1.2:g=${d(-3 * k)}`, `equalizer=f=3200:t=q:w=1:g=${d(3.5 * k)}`, `highshelf=f=10000:g=${d(2 * k)}`);
  if (t >= 0.01) f.push(`highshelf=f=4500:g=${d(-6 * t)}`, `equalizer=f=220:t=q:w=1:g=${d(2 * t)}`);
  if (t <= -0.01) f.push(`highshelf=f=4500:g=${d(-4 * t)}`);
  if (k >= 0.01 || t <= -0.01) f.push(`deesser=i=${d(0.2 + 0.3 * Math.max(k, -t))}`);
  return f.map((x) => `${x},`).join("");
}

/**
 * The recording's sound with the background noise taken out by DeepFilterNet: mono, 48 kHz, in step with the
 * picture. Made once per recording and kept in storage/voice. Null when DeepFilterNet is not installed.
 */
export async function cleanVoice(raw: string): Promise<string | null> {
  if (!deepFilterAvailable()) return null;
  const s = await stat(raw);
  const key = createHash("sha1").update(`${path.resolve(raw)}|${s.size}|${s.mtimeMs}|${NOISE_REDUCTION_DB}`).digest("hex").slice(0, 20);
  const store = await dir("voice");
  const out = path.join(store, `${key}.wav`);
  if (existsSync(out)) return out;
  // Already being made (started when the recording arrived): wait for that one instead of making it twice.
  const running = cleaning.get(key);
  if (running) return running;
  const job = makeClean(raw, key, store, out).finally(() => cleaning.delete(key));
  cleaning.set(key, job);
  return job;
}

const cleaning = new Map<string, Promise<string>>();

async function makeClean(raw: string, key: string, store: string, out: string): Promise<string> {
  const work = path.join(store, `${key}-${process.pid}-${Date.now()}`);
  await mkdir(work, { recursive: true });
  try {
    const wav = path.join(work, "voice.wav");
    await ffmpeg(["-v", "error", "-y", "-i", raw, "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", wav]);
    // -D: undo the model's delay, so the voice stays in step with the lips.
    await run(DEEPFILTER, ["-D", "-a", String(NOISE_REDUCTION_DB), "-o", path.join(work, "out"), wav]);
    await rename(path.join(work, "out", "voice.wav"), out).catch(async (e) => {
      // Another render made it first.
      if (!existsSync(out)) throw e;
    });
    return out;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-2000)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Background noise removal failed (${code}): ${log.trim().split("\n").pop() ?? ""}`))));
  });
}

/** Loudness (LUFS) and true peak (dBTP) of the kept parts of a file, through `chain`. */
export function measureKept(file: string, segments: { from: number; to: number }[], chain: string): Promise<{ loudness: number; peak: number }> {
  const keep = segments.map((s) => `between(t,${s.from.toFixed(3)},${s.to.toFixed(3)})`).join("+") || "1";
  return new Promise((resolve, reject) => {
    const child = spawn(
      FFMPEG,
      ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", `aselect='${keep}',asetpts=N/SR/TB,${chain},ebur128=peak=true`, "-f", "null", "-"],
      { windowsHide: true },
    );
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-4000)));
    child.on("error", reject);
    child.on("close", () => {
      const sum = log.slice(log.lastIndexOf("Summary"));
      const num = (m: RegExpExecArray | null) => (m && m[1] !== "-inf" ? Number(m[1]) : -70);
      resolve({ loudness: num(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(sum)), peak: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(sum)) });
    });
  });
}

export type VoiceLevel = { gain: number; loudness: number; peak: number; capped: boolean };

/**
 * The gain that brings the voice to `target` LUFS (plus the editor's `adjust`), measured through the real chain
 * (`pre`: filters before it, such as the fallback noise filter). Never so much that the limiter would have to take
 * more than LIMITER_WORK_DB off the loudest peak: a low voice is raised only as far as it can be without breaking
 * up. `capped` says it stayed under the target (peaks, or MAX_GAIN).
 */
export async function voiceLevel(file: string, segments: { from: number; to: number }[], target: number, adjust = 0, pre = ""): Promise<VoiceLevel> {
  const want = target + adjust;
  const limit = PEAK_CEILING + LIMITER_WORK_DB;
  const clamp = (g: number) => Math.max(MIN_GAIN, Math.min(MAX_GAIN, g));
  const measure = (g: number) => measureKept(file, segments, voiceChain(g, pre));
  const first = await measure(0);
  if (first.loudness <= -69) return { gain: 0, loudness: first.loudness, peak: first.peak, capped: false };
  // Measured again after each step (the fallback noise filter does not scale evenly with level).
  let gain = clamp(want - first.loudness);
  let m = await measure(gain);
  for (let i = 0; i < 4; i++) {
    const next = clamp(gain + Math.min(want - m.loudness, limit - m.peak));
    if (Math.abs(next - gain) < 0.25) break;
    gain = next;
    m = await measure(gain);
  }
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { gain: r1(gain), loudness: r1(m.loudness), peak: r1(m.peak), capped: m.loudness < want - 0.5 };
}
