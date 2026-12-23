import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { FFMPEG, ffmpeg, ffmpegOutput } from "./ffmpeg";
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
/**
 * Myth vs Fact: the uncleaned voice has sharper peaks, and stopped 2.5 LUFS under its sample's doctor (−16.4). At 5.5 dB
 * it gets there, and only its sharpest peaks are touched.
 */
export const MYTH_LIMITER_WORK_DB = 5.5;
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
/** Myth vs Fact: the question voice's pitch change as a filter (ending in a comma), empty at 0. */
export const QUESTION_PITCH_MAX = 6;
export function questionPitchFilter(semis: number | undefined): string {
  const p = Math.max(-QUESTION_PITCH_MAX, Math.min(QUESTION_PITCH_MAX, Number.isFinite(semis) ? semis! : 0));
  return Math.abs(p) >= 0.05 ? `rubberband=pitch=${(2 ** (p / 12)).toFixed(4)}:formant=preserved:pitchq=quality,` : "";
}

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
/** Where the recording's cleaned voice is kept (it may not have been made). For deleting it with the recording. */
export async function cleanVoiceFile(raw: string): Promise<string | null> {
  const s = await stat(raw).catch(() => null);
  if (!s) return null;
  const key = createHash("sha1").update(`${path.resolve(raw)}|${s.size}|${s.mtimeMs}|${NOISE_REDUCTION_DB}`).digest("hex").slice(0, 20);
  return path.join(await dir("voice"), `${key}.wav`);
}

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

/** Voice levels are read in steps of 20 ms (960 samples at 48 kHz). */
const STEP = 960;
const SPEECH = {
  /** A step is speech this far over the room's noise, and no further than `under` below the usual speech (dB). */
  overNoise: 10, under: 24,
  /** Gaps between sounds up to this long (steps) belong to the speech; it also reaches this far either side. */
  gap: 12, reach: 4,
  /** Noise this far under the speech (dB) is not heard behind it: the original sound is used whole, else `noisy` of it. */
  clear: 28, noisy: 0.65,
};

/**
 * How much of the original sound each 20 ms step uses (0–1), the rest coming from the cleaned voice. DeepFilterNet
 * sometimes takes speech for noise: in a real Myth vs Fact recording the answer's first word lost 20–27 dB, and soft
 * word ends 5–10 dB (2026-12-16). So wherever there is speech the original is used; only the gaps are cleaned.
 */
export function originalShare(levels: number[]): number[] {
  const sorted = levels.filter((l) => l > -100).sort((a, b) => a - b);
  if (!sorted.length) return levels.map(() => 0);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const noise = at(0.05), speech = at(0.85);
  const line = Math.max(speech - SPEECH.under, Math.min(noise + SPEECH.overNoise, speech - 8));
  const on = levels.map((l) => l >= line);
  for (let i = 0, last = -1; i < on.length; i++) {
    if (!on[i]) continue;
    if (last >= 0 && i - last > 1 && i - last - 1 <= SPEECH.gap) on.fill(true, last + 1, i);
    last = i;
  }
  const share = speech - noise >= SPEECH.clear ? 1 : SPEECH.noisy;
  const out = levels.map(() => 0);
  on.forEach((v, i) => v && out.fill(share, Math.max(0, i - SPEECH.reach), i + SPEECH.reach + 1));
  return out;
}

/** The samples of a 16-bit mono WAV (the "data" chunk wherever it sits). */
function wavSamples(b: Buffer): Int16Array {
  let p = 12;
  while (p + 8 <= b.length && b.toString("latin1", p, p + 4) !== "data") p += 8 + b.readUInt32LE(p + 4) + (b.readUInt32LE(p + 4) % 2);
  const size = Math.min(b.readUInt32LE(p + 4), b.length - p - 8) & ~1;
  return new Int16Array(b.buffer.slice(b.byteOffset + p + 8, b.byteOffset + p + 8 + size));
}

/**
 * The recording's voice with only the gaps between words cleaned: the doctor is never lowered (Myth vs Fact). Made
 * once per recording and kept beside the cleaned voice. Null when DeepFilterNet is not installed.
 */
export async function keptVoice(raw: string): Promise<string | null> {
  const clean = await cleanVoice(raw);
  if (!clean) return null;
  const out = clean.replace(/\.wav$/, "-kept.wav");
  if (existsSync(out)) return out;
  const tag = `${process.pid}-${Date.now()}`;
  const wav = `${out}.${tag}.raw.wav`, part = `${out}.${tag}.part.wav`;
  try {
    await ffmpeg(["-v", "error", "-y", "-i", raw, "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", wav]);
    const a = wavSamples(await readFile(wav));
    const b = wavSamples(await readFile(clean));
    const steps = Math.ceil(a.length / STEP);
    const levels = Array.from({ length: steps }, (_, k) => {
      let e = 0;
      const end = Math.min(a.length, (k + 1) * STEP);
      for (let i = k * STEP; i < end; i++) e += (a[i] / 32768) ** 2;
      return 10 * Math.log10(e / (end - k * STEP) + 1e-12);
    });
    const share = originalShare(levels);
    const mixed = Buffer.alloc(a.length * 2);
    for (let i = 0; i < a.length; i++) {
      // From the middle of one step to the middle of the next, so it never clicks.
      const x = i / STEP - 0.5, k = Math.floor(x), f = x - k;
      const s = (share[Math.max(0, k)] ?? 0) * (1 - f) + (share[Math.min(steps - 1, k + 1)] ?? 0) * f;
      mixed.writeInt16LE(Math.round(a[i] * s + (b[i] ?? 0) * (1 - s)), i * 2);
    }
    const pcm = `${part}.pcm`;
    await writeFile(pcm, mixed);
    try {
      await ffmpeg(["-v", "error", "-y", "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", pcm, "-c:a", "pcm_s16le", part]);
    } finally {
      await rm(pcm, { force: true });
    }
    await rename(part, out).catch((e) => {
      if (!existsSync(out)) throw e;
    });
    return out;
  } finally {
    await rm(wav, { force: true });
    await rm(part, { force: true });
  }
}

/**
 * Levelling the doctor (Myth vs Fact, 2026-12-17): the level is read over about `window` seconds of speech and brought to
 * the voice's own usual level, up by at most `up` dB and down by at most `down`. Slower than words, so emphasis stays.
 */
const RIDE = { window: 2.4, up: 6, down: 4, below: 22 };

/** The gain (dB) of each 20 ms step: what evens the speech out. `kept`: the steps that are in the film. */
export function ridingGains(levels: number[], kept: boolean[]): number[] {
  const inside = levels.filter((l, i) => kept[i] && l > -100).sort((a, b) => a - b);
  if (inside.length < 10) return levels.map(() => 0);
  const loud = inside[Math.floor(inside.length * 0.95)];
  const power = levels.map((l, i) => (kept[i] && l > loud - RIDE.below ? 10 ** (l / 10) : 0));
  const half = Math.round(RIDE.window / 0.02 / 2);
  // Running sums of the speech's power and of how much speech there is.
  const p = [0], n = [0];
  for (const v of power) {
    p.push(p.at(-1)! + v);
    n.push(n.at(-1)! + (v > 0 ? 1 : 0));
  }
  // The usual level, as loudness is judged: steps far below the rest (word ends, breaths) count little.
  const usual = 10 * Math.log10(p.at(-1)! / n.at(-1)!);
  let last = 0;
  const want = levels.map((_, i) => {
    const a = Math.max(0, i - half), b = Math.min(levels.length, i + half + 1);
    const heard = n[b] - n[a];
    if (heard >= half * 0.3) last = Math.max(-RIDE.down, Math.min(RIDE.up, usual - 10 * Math.log10((p[b] - p[a]) / heard)));
    return last;
  });
  // Eased over half a second, so the level glides.
  const ease = 12;
  const s = [0];
  for (const v of want) s.push(s.at(-1)! + v);
  return want.map((_, i) => {
    const a = Math.max(0, i - ease), b = Math.min(want.length, i + ease + 1);
    return (s[b] - s[a]) / (b - a);
  });
}

/** The voice with its level evened out over the kept parts, written to `out` (a mono 48 kHz WAV). */
export async function levelVoice(file: string, segments: { from: number; to: number }[], out: string): Promise<string> {
  const pcm = await ffmpegOutput(["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", "-f", "s16le", "-"]);
  const x = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength & ~1)));
  const steps = Math.ceil(x.length / STEP);
  const levels = Array.from({ length: steps }, (_, k) => {
    let e = 0;
    const end = Math.min(x.length, (k + 1) * STEP);
    for (let i = k * STEP; i < end; i++) e += (x[i] / 32768) ** 2;
    return 10 * Math.log10(e / (end - k * STEP) + 1e-12);
  });
  const kept = levels.map((_, k) => segments.some((s) => (k + 0.5) * 0.02 >= s.from && (k + 0.5) * 0.02 <= s.to));
  const gain = ridingGains(levels, kept).map((g) => 10 ** (g / 20));
  // Turned down only when raising it would go over full scale: a quiet recording needs all the gain the film can give.
  let peak = 1;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]) * gain[Math.min(steps - 1, Math.floor(i / STEP))]);
  const room = Math.min(1, 31000 / peak);
  const y = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) {
    const at = i / STEP - 0.5, k = Math.floor(at), f = at - k;
    const g = gain[Math.max(0, k)] * (1 - f) + gain[Math.min(steps - 1, k + 1)] * f;
    y.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * g * room))), i * 2);
  }
  const raw = `${out}.pcm`;
  await writeFile(raw, y);
  try {
    await ffmpeg(["-v", "error", "-y", "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", raw, "-c:a", "pcm_s16le", out]);
  } finally {
    await rm(raw, { force: true });
  }
  return out;
}

/** How bright a voice is: its loudness above 4 kHz against that below 1 kHz (dB). */
async function brightness(file: string, segments: { from: number; to: number }[]): Promise<number> {
  const [high, low] = await Promise.all([measureKept(file, segments, "highpass=f=4000:p=2,highpass=f=4000:p=2"), measureKept(file, segments, "highpass=f=90,lowpass=f=1000:p=2,lowpass=f=1000:p=2")]);
  return high.loudness - low.loudness;
}

/** How much of the difference in brightness is taken out, and the most (dB): the question still sounds like itself. */
const SOFTEN = { share: 0.6, most: 8 };

/**
 * The question voice matched to the doctor (Myth vs Fact, 2026-12-17). The questions were all given one gain, and an AI
 * voice has 10 to 15 dB more above 4 kHz than a doctor in a room, so at the same loudness it still cut through. Each
 * question's filters: the top brought towards the doctor's, then its own gain to `target` LUFS, measured through them and
 * the film's limiter.
 */
export async function matchQuestions(voice: string, pieces: { from: number; to: number }[], doctor: { file: string; segments: { from: number; to: number }[] }, target: number, limit: number): Promise<string[]> {
  const [q, d] = await Promise.all([brightness(voice, pieces), brightness(doctor.file, doctor.segments)]);
  const cut = Math.max(0, Math.min(SOFTEN.most, (q - d) * SOFTEN.share));
  const soft = `highpass=f=70,${cut >= 0.5 ? `highshelf=f=3500:g=${(-cut).toFixed(1)},` : ""}`;
  const chain = (g: number) => `${soft}volume=${g.toFixed(2)}dB,alimiter=limit=${limit}:attack=1:release=50:level=false`;
  return Promise.all(
    pieces.map(async (p) => {
      let g = 0;
      for (let i = 0; i < 4; i++) {
        const { loudness } = await measureKept(voice, [p], chain(g));
        if (loudness <= -69 || Math.abs(target - loudness) < 0.15) break;
        g = Math.max(-20, Math.min(30, g + target - loudness));
      }
      return chain(g);
    }),
  );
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
 * more than `work` dB off the loudest peak: a low voice is raised only as far as it can be without breaking
 * up. `capped` says it stayed under the target (peaks, or MAX_GAIN).
 */
export async function voiceLevel(file: string, segments: { from: number; to: number }[], target: number, adjust = 0, pre = "", work = LIMITER_WORK_DB): Promise<VoiceLevel> {
  const want = target + adjust;
  const limit = PEAK_CEILING + work;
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
