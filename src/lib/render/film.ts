import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync } from "node:fs";
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { brandFile, endScreen, logoBox, manifest, pickMusic } from "@/lib/brand/assets";
import { logoOnEndScreen } from "@/lib/brand/hospitals";
import { refreshHospitals } from "@/lib/brand/hospitals-store";
import type { AudioAnalysis } from "@/lib/media/audio";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe, type Probe } from "@/lib/media/probe";
import { QSV_INPUT, qsvFor } from "@/lib/media/hwaccel";
import { keptVoice, levelVoice, matchQuestions, MYTH_LIMITER_WORK_DB, questionPitchFilter, VOICE_TARGET_LUFS, voiceChain, voiceLevel, voiceTone, type VoiceLevel } from "@/lib/media/voice";
import { GUARD } from "./guard";
import { guardLineRaster } from "./guard-text";
import { musicLoudness, mythMusicLevels } from "./music";
import { QUESTION } from "./ask-expert";
import { captionRaster, gradientRaster, LONG_SUBTITLE, shortTextRaster, shortTextSlideX, subtitlePages, subtitleRaster, titleBackgroundRaster, titleCardRaster } from "./layouts";
import { BGCUT, brollFadeRaster, phraseRaster, phraseStates } from "./bgcut";
import { TESTIMONIAL, testimonialCaptionRaster, testimonialLongCaptionRaster } from "./testimonial";
import { DOCTOR_STORY_LONG, storyLongTitleRaster } from "./doctor-story";
import { zoomFilters } from "./zooms";
import { blurWhere } from "@/lib/media/face";
import type { Matte } from "@/lib/media/matte";
import { blackBorders } from "@/lib/media/borders";
import { cardTimes, OPENING, QUESTION_CARD, type MythCard } from "./myth";
import { spliceTimeline } from "./myth-timeline";
import { graphicFit, graphicFitChain } from "./broll-fit";
import { bgcutGeometry, brollGeometry } from "./broll-frame";
import { slideTimes } from "./transitions";
import { CANVAS, DEFAULT_BROLL_FRAME, filmFps, framingChain, framingChainQsv, framingChainWith, lutyuv, smoothChain, type BrollFrame, type EditSettings } from "./settings";
import { chunkFrames, gridCards, gridLayers, gridTimeline, planPieces, spanFrames, totalFrames } from "./pieces";
import { rasterSvg, type Raster } from "./text";
import type { Timeline } from "./timeline";

export { CANVAS };

const JOIN_FADE = 0.012;
/**
 * Measured on Shorts 2 (quietest moments vs median speech): the bed sits ≈ 14 dB under the voice where ours
 * sat ≈ 20 dB under at −12; −9 brings it close without crowding the voice. End screen: music ≈ 6 dB over it.
 */
const MUSIC_BED_DB = -9;
const MUSIC_END_DB = 6;
/** Ask the Expert: the question voice this far under the doctor (dB). */
const QUESTION_UNDER_DB = -2;
/** The limiter keeps loud voices near this; the music is set against what is actually heard. */
const VOICE_CEILING_LUFS = -9;
/** End-screen music never louder than this (Shorts 2 end screen measures −6.0 LUFS). */
const MUSIC_END_MAX_LUFS = -6;
/** B-roll slide, read frame by frame from Shorts 2 (25 fps): seconds before/after the cut, slide distances as a share of the width, blur sigmas. */
/**
 * The sample's whoosh is a bright hiss: at each cut it rises ≈ 7 dB over the surrounding sound at 2.8–5.6 kHz,
 * ≈ 20 dB at 5.6–11 kHz and ≈ 13 dB above 11 kHz, with nothing below 2 kHz. Ours is darker, so it is shaped to match.
 */
const TRANSITION_EQ = "highpass=f=4000:poles=2,treble=g=14:f=9000";
export const SLIDES = {
  /**
   * Shorts: soft and continuous since 2026-12-17 (the sample's 35 % jump with its mirrored faces was seen as a glitch):
   * the outgoing shot eases off to the left, melts into the incoming one (`fade`), which glides in from the right.
   */
  short: { before: 0.13, after: 0.42, settle: 0.4, out: 0.07, in: 0.1, blurOut: 20, blurIn: 22, fade: 0.2 },
  /**
   * The long sample (28.9 s, 30 fps) is gentler: the outgoing shot smears for one frame, the incoming one starts only
   * ≈ 14 % of the width off and settles over ≈ 0.25 s under a strong blur. Shorts 2's wider slide looked jumpy in
   * long films (the mirrored edges doubled the corner logo).
   */
  long: { before: 0.04, after: 0.3, settle: 0.26, out: 0.1, in: 0.14, blurOut: 30, blurIn: 45, fade: 0 },
} as const;
/** Whoosh level against the voice, after the shaping above (matches Shorts 2's rise at the cuts within ≈ 2 dB above 5.6 kHz). */
const TRANSITION_DB = 5;

export type FilmBroll = {
  slide: number;
  kind: "video" | "photo";
  path: string;
  duration: number | null;
  width?: number | null;
  height?: number | null;
  frame?: Partial<BrollFrame>;
};

export type FilmInput = {
  raw: string;
  probe: Probe;
  analysis: Pick<AudioAnalysis, "floor" | "loudness">;
  timeline: Timeline;
  hospital: string;
  brolls: FilmBroll[];
  settings: EditSettings;
  workDir: string;
  out: string;
  /**
   * Where the film's pieces are kept between renders (one folder per edit); a render reuses the ones whose contents did
   * not change and removes the rest. Without it, pieces go in the work folder and nothing is reused.
   */
  pieceDir?: string;
  /** Optional thumbnail image, embedded as the file's cover picture (players and file browsers show it). */
  thumbnail?: string | null;
  /** Extra overlay layers (the name plate) added by later stages. Times are the film's own (cards included). */
  extraLayers?: Layer[];
  /**
   * Myth vs Fact: one clip per card in timeline.myth.cards (myth-cards.ts), and the recording of the questions read
   * aloud (each card plays its own piece of it).
   */
  myth?: { clips: string[]; voice: string | null };
  /** BG cut: the doctor's mask (media/matte.ts) for each b-roll, by slide. */
  bgcut?: { mattes: Record<number, Matte> };
  /**
   * Patient testimonial (testimonial.ts): the mask of the patient's face over the whole speech (media/face.ts; null
   * when no face was found), and its #VoicesOfRecovery end card (a still; null: the usual end screen).
   */
  testimonial?: { faceMask: string | null; endCard: string | null; endCardLength?: number };
  /**
   * Patient testimonial told by the doctor (doctor-story.ts): its own on-screen text (one colour a panel, sliding in)
   * and the "Stay tuned for Part n" card before the end screen (null: none).
   */
  doctorStory?: { partCard: { file: string; length: number } | null };
  /** Ask the Expert (ask-expert.ts): the recording of the question read aloud, played over timeline.question. */
  question?: { voice: string } | null;
  onProgress?: (fraction: number) => void;
  /**
   * A preview (2026-12-22): only these seconds of the film (its own time, end screen included), at half size. Only the
   * chunks they fall in are made, and they are the film's own chunks, kept with the others, so the render that follows
   * uses them as they are.
   */
  window?: { start: number; end: number };
};

/** A full-frame overlay fed only for its own seconds. */
export type Layer = { input: string[]; chain: string; x?: string; y?: string; start: number; end: number };

const r3 = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** With RENDER_PROFILE set to a file path, appends how long each stage of a render took to that file. */
function stopwatch() {
  let last = Date.now();
  return (stage: string) => {
    const file = process.env.RENDER_PROFILE;
    if (!file) return;
    const now = Date.now();
    appendFileSync(file, `${stage}: ${((now - last) / 1000).toFixed(1)} s
`);
    last = now;
  };
}

/**
 * Still images (PNG overlays, JPEG/PNG photos) to the film's colours. The film is BT.709; FFmpeg turns RGB into YUV
 * with the BT.601 matrix unless told otherwise, which made every overlay darker and duller than drawn (the subtitle
 * green #2A9962 came out as #1F885F). Videos are left alone: they are YUV already.
 */
export const STILL_TO_FILM = "scale=out_color_matrix=bt709:out_range=tv,format=yuva420p";

/**
 * Limiter ceiling: −1.5 dBFS (0.841). The film must never pass −1 dBFS; the AAC encoder overshoots bright sounds
 * (the transition whoosh) by up to about 1 dB, so the limiter leaves that much room.
 */
const LIMIT = 0.841;

/** The film's sound never goes above this (dBFS), measured in the finished file. */
export const CEILING_DB = -1;

/** Loudest sample of a file's sound, in dBFS. astats measures in floating point, so peaks above full scale show. */
export function audioPeakDb(file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "astats=measure_perchannel=none", "-f", "null", "-"], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d: Buffer) => (log = (log + d.toString()).slice(-4000)));
    child.on("error", reject);
    child.on("close", () => {
      const m = /Peak level dB: (-?[\d.]+|-inf)/.exec(log);
      if (!m) reject(new Error("Could not measure the film's sound."));
      else resolve(m[1] === "-inf" ? -Infinity : Number(m[1]));
    });
  });
}

/**
 * The AAC encoder can push short, bright sounds above the limiter's ceiling (by up to ~3 dB on dense, heavily limited
 * sound). If the finished film's peak is above CEILING_DB, its sound is encoded again from the uncompressed mix, a
 * little quieter, with the video copied untouched. A film already within the ceiling is left exactly as it is.
 */
async function keepUnderCeiling(out: string, mix: string, hasCover: boolean, workDir: string) {
  let gain = 0;
  for (let tries = 0; tries < 3; tries++) {
    const peak = await audioPeakDb(out);
    if (peak <= CEILING_DB) return;
    gain += CEILING_DB - 0.3 - peak;
    const tmp = path.join(workDir, `quieter${path.extname(out)}`);
    await ffmpeg([
      "-i", out, "-i", mix,
      "-map", "0:v:0", "-map", "1:a:0", ...(hasCover ? ["-map", "0:v:1"] : []),
      "-c", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-af", `volume=${gain.toFixed(2)}dB`,
      ...(hasCover ? ["-disposition:v:1", "attached_pic"] : []),
      "-movflags", "+faststart", tmp,
    ]);
    await rename(tmp, out);
  }
}

/** The film's frame rate for a recording: at least 30 fps (see filmFps). */
export function fpsOf(p: Probe): string {
  return filmFps(p.fps);
}

/** FFmpeg scale + crop for a b-roll clip, from the shared geometry. */
export function brollChain(g: ReturnType<typeof brollGeometry>): string {
  return `scale=${Math.round(g.media.width)}:${Math.round(g.media.height)},crop=${g.box.width}:${g.box.height}:${Math.round(-g.media.left)}:${Math.round(-g.media.top)}`;
}

/** Intervals of [0, total] not covered by any of `hidden`. */
export function visibleStretches(total: number, hidden: { start: number; end: number }[]) {
  const out: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const h of [...hidden].sort((a, b) => a.start - b.start)) {
    if (h.start > cursor + 0.01) out.push({ start: cursor, end: h.start });
    cursor = Math.max(cursor, h.end);
  }
  if (cursor < total - 0.01) out.push({ start: cursor, end: total });
  return out;
}

/** The corner logo comes and goes over this long at a soft b-roll cut (about the time the shots take to change). */
export const LOGO_FADE = 0.2;
/** Between two shots that hide it, the logo stays away unless it can be up this long: a shorter show is a blink. */
const LOGO_MIN = 0.8;

/**
 * When the corner logo is up (film seconds). At a soft cut (`soft`: b-roll slides, BG cut's b-roll) it fades, out from
 * the cut on and in from the cut on; at a straight cut (title card, testimonials) it goes and comes with the picture.
 */
export function logoStretches(total: number, hidden: { start: number; end: number }[], soft: number[]) {
  const isSoft = (x: number) => soft.some((s) => Math.abs(s - x) < 0.05);
  return visibleStretches(total, hidden)
    .filter((s) => s.start <= 0.01 || s.end >= total - 0.01 || s.end - s.start >= LOGO_MIN)
    .map((s) => ({ ...s, fadeIn: s.start > 0.01 && isSoft(s.start), fadeOut: s.end < total - 0.01 && isSoft(s.end) }));
}

export type FilmResult = {
  duration: number;
  voice: VoiceLevel & { denoise: "deepfilter" | "ffmpeg" | null };
  hardware: boolean;
  /** Picture chunks (end screen included) made for this render, and those kept from an earlier one. */
  pieces: { made: number; reused: number };
};

/** Bump when the drawing of the picture changes, so chunks kept from earlier renders are made again. */
const PIECES_VERSION = 7;
/** Picture chunks made at the same time (each FFmpeg also uses several cores). */
const PARALLEL = 3;
/** Every chunk is encoded the same way, so they join without being encoded again. */
const VIDEO_CODEC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-video_track_timescale", "90000"];

/** A picture chunk, the end screen or the sound: what FFmpeg is given, and the fingerprint of everything in it. */
type Job = { args: string[]; graph: string[]; key: string };

/** Fingerprint of a job: its graph, its inputs (files by path, size and time changed) and anything else that matters. */
async function fingerprint(args: string[], graph: string[], workDir: string, extra: unknown): Promise<string> {
  const inputs = await Promise.all(
    args.map(async (a) => {
      if (!path.isAbsolute(a)) return a;
      // A numbered series of frames ("plate/%05d.png"): every frame's contents. Drawn again each render under the
      // same names, so names alone kept an old name plate (2026-12-11).
      if (/%\d*d/.test(a)) return `${path.relative(workDir, a)}|${await seriesHash(a)}`;
      // Drawn for this render (its folder is made new each time): by contents, not by name or time.
      if (a.startsWith(workDir)) return `${path.relative(workDir, a)}|${await contentHash(a)}`;
      const s = await stat(a).catch(() => null);
      return s ? `${a}|${s.size}|${s.mtimeMs}` : a;
    }),
  );
  return createHash("sha1").update(JSON.stringify({ v: PIECES_VERSION, inputs, graph, extra })).digest("hex").slice(0, 24);
}

async function contentHash(file: string): Promise<string> {
  const data = await readFile(file).catch(() => null);
  return data ? createHash("sha1").update(data).digest("hex") : "missing";
}

/** One hash over every file of a numbered series (FFmpeg's "name%05d.png"), in order. */
async function seriesHash(pattern: string): Promise<string> {
  const dir = path.dirname(pattern);
  const m = /^(.*)%(\d*)d(.*)$/.exec(path.basename(pattern))!;
  const [, before, , after] = m;
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.startsWith(before) && n.endsWith(after) && /^\d+$/.test(n.slice(before.length, n.length - after.length))).sort();
  const h = createHash("sha1");
  for (const n of names) h.update(n).update((await readFile(path.join(dir, n)).catch(() => Buffer.alloc(0))) as Buffer);
  return h.digest("hex");
}

/** Runs jobs, at most `limit` at a time. */
async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await run(items[next++]);
  }));
}

/**
 * Renders the film in pieces (pieces.ts): the picture in chunks, each kept under a fingerprint of everything in it,
 * so a render after a change makes again only the chunks the change touches; the sound in one pass, kept the same way;
 * then the chunks joined as they are and the sound added.
 */
export async function renderFilm(given: FilmInput): Promise<FilmResult> {
  refreshHospitals();
  // FFmpeg runs in the work folder (see writePng): every other file is given by its full path.
  const f: FilmInput = {
    ...given,
    raw: path.resolve(given.raw),
    out: path.resolve(given.out),
    workDir: path.resolve(given.workDir),
    pieceDir: path.resolve(given.pieceDir ?? path.join(given.workDir, "pieces")),
    brolls: given.brolls.map((b) => ({ ...b, path: path.resolve(b.path) })),
  };
  const { settings } = f;
  const pieceDir = f.pieceDir!;
  await mkdir(f.workDir, { recursive: true });
  await mkdir(pieceDir, { recursive: true });
  const lap = stopwatch();

  // Myth vs Fact: everything below works in the film's own time, with the cards between the doctor's answers.
  const cardsRaw = f.myth && f.timeline.myth ? cardTimes(f.timeline.myth.cards) : [];
  if (cardsRaw.length && f.myth!.clips.length !== cardsRaw.length) throw new Error("The Myth vs Fact cards are not ready.");
  const spliced = cardsRaw.length ? spliceTimeline(f.timeline) : f.timeline;
  const { w: W, h: H } = CANVAS[spliced.format];
  const FPS = fpsOf(f.probe);
  const [fpsN, fpsD = "1"] = FPS.split("/");
  const fpsNum = Number(fpsN) / Number(fpsD);

  // The frame grid: every part its own whole number of frames, everything laid over the film placed on it.
  const pieces = planPieces(spliced.segments, cardsRaw, fpsNum);
  const t = gridTimeline(spliced, pieces, fpsNum);
  const cards = gridCards(pieces, cardsRaw, fpsNum);
  const layers = gridLayers(f.extraLayers ?? [], pieces, fpsNum);
  const filmFrames = totalFrames(pieces);

  /** Stills are named by their content: the same drawing is written once and reads the same in every fingerprint. */
  const written = new Set<string>();
  const writePng = async (r: Raster) => {
    const name = `p${createHash("sha1").update(r.png).digest("hex").slice(0, 20)}.png`;
    if (!written.has(name)) {
      written.add(name);
      await writeFile(path.join(f.workDir, name), r.png);
    }
    return name;
  };

  const bg = f.bgcut;
  const tm = f.testimonial;
  const m = await manifest();
  // One size and place for every type of a format (2026-12-17).
  const logo = await logoBox(f.hospital, t.format);
  // Long testimonial told by the doctor: its own subtitles and title card (doctor-story.ts DOCTOR_STORY_LONG).
  const storyLong = t.captionStyle === "story-long";
  const grade = [lutyuv(settings.colour), smoothChain(settings.colour)].filter(Boolean).join(",");
  const SLIDE = SLIDES[t.format];
  const slides = bg || tm ? [] : slideTimes(t.brolls, t.duration);

  // BG cut captions (bgcut.ts phraseStates): each word appears as it is said and the line re-centres; the key word has
  // one small faint frame; in some lines said words fade to ghosts; the line goes at once. Every look is a run of whole
  // film frames (from the first frame at or after its start to the first at or after its end); a chunk shows the runs
  // that fall in it as a numbered picture per frame, read at the film's frame rate, so frame n is exactly look n.
  const frame = 1 / fpsNum;
  const looks: { f0: number; f1: number; png: string }[] = [];
  let phraseBox: Raster | null = null;
  for (const p of t.phrases ?? []) {
    const texts = p.words.map((w) => w.text);
    for (const st of phraseStates(p, frame)) {
      const f0 = Math.max(looks.at(-1)?.f1 ?? 0, Math.ceil(st.start * fpsNum - 1e-6));
      const f1 = Math.ceil(st.end * fpsNum - 1e-6);
      if (f1 <= f0) continue;
      const r = phraseRaster(texts, p.hero, st.shown, st);
      phraseBox ??= r;
      looks.push({ f0, f1, png: await writePng(r) });
    }
  }

  // The corner logo: hidden while b-roll or a title card fills the screen (BG cut: under b-roll and the poster).
  const logoTimes = logoStretches(
    t.duration,
    [
      ...t.brolls.filter((b) => {
        const fr = { ...DEFAULT_BROLL_FRAME, ...f.brolls.find((x) => x.slide === b.slide)?.frame };
        return bg || fr.scale >= 0.99;
      }),
      // The long testimonial told by the doctor keeps its logo over the title card (its sample).
      ...(storyLong ? [] : t.titleCards),
      ...(bg ? cards.filter((c) => c.card.kind === "poster") : []),
    ],
    bg ? t.brolls.flatMap((b) => [b.start, b.end]) : slides,
  );

  // Where the picture may be cut: nowhere inside anything laid over the film.
  const spans = [
    ...t.brolls,
    ...t.panels,
    ...t.titleCards,
    ...(t.captions ?? []),
    ...(t.phrases ?? []).map((p) => ({ start: p.words[0]?.start ?? p.end, end: p.end })),
    ...layers,
    ...(t.zooms ?? []),
    ...slides.map((T) => ({ start: T - SLIDE.before, end: T + SLIDE.after })),
    ...logoTimes.flatMap((s) => [...(s.fadeIn ? [s.start] : []), ...(s.fadeOut ? [s.end] : [])]).map((x) => ({ start: x, end: Math.min(t.duration, x + LOGO_FADE) })),
  ].map((s) => spanFrames(s.start, s.end, fpsNum));
  for (const l of looks) spans.push({ a: l.f0, b: l.f1 });
  // Guard of Honour: each clip plays on past its cut, fading out over the start of the next one (or the end screen).
  const fadeFrames = t.dissolve ? Math.max(1, Math.round(t.dissolve * fpsNum)) : 0;
  if (fadeFrames) for (const p of pieces.slice(1)) spans.push({ a: p.g, b: Math.min(p.g + fadeFrames, filmFrames) });
  /** The frames of the recording straight after a kept part, framed and graded as the film, from `skip` frames in. */
  const tail = (from: number, skip: number, count: number) => ({
    input: ["-ss", r3(from + skip / fpsNum), "-t", r3(count / fpsNum + 0.2), "-an", "-i", f.raw],
    chain: `${framingChain(settings.framing, W, H)},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop=${fadeFrames},trim=end_frame=${count},format=yuv420p${grade ? `,${grade}` : ""},setpts=PTS-STARTPTS`,
  });
  const fadeAway = (skip: number) => `format=yuva420p,fade=t=out:st=${r3(-skip / fpsNum)}:d=${r3(fadeFrames / fpsNum)}:alpha=1`;
  const cuts = chunkFrames(pieces, spans, fpsNum);
  lap("planned");

  // The doctor's 4K recording is decoded, cut out and scaled on the Intel graphics chip when it can be (qsvFor).
  const qsv = await qsvFor(f.raw, f.probe);

  /**
   * The picture of frames [k0, k1) of the film, everything in it in the chunk's own time. `hw`: the recording read on
   * the graphics chip. Seeking there lands near, not on, the time asked for, so it seeks 3 s early, keeps the frames'
   * own times (-copyts) and cuts at the exact time; measured against the processor at three points of the long
   * validation recording, the frames match one for one (41–43 dB, the scalers differ).
   */
  const pictureJob = async (k0: number, k1: number, hw = qsv): Promise<Job> => {
    const A = k0 / fpsNum;
    const D = (k1 - k0) / fpsNum;
    const inChunk = <T extends { start: number; end: number }>(x: T) => x.end > A + 1e-6 && x.start < A + D - 1e-6;
    const local = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: x.start - A, end: x.end - A });
    const args: string[] = [];
    let n = 0;
    const input = (a: string[]) => {
      // FFmpeg runs in the work folder: every input file by its full path (a caller may give a relative one, such as
      // the name plate's frames).
      args.push(...a.map((v, i) => (a[i - 1] === "-i" && !/^(pipe:|lavfi|-)/.test(v) ? path.resolve(v) : v)));
      return n++;
    };
    const graph: string[] = [];
    let stills = 0;
    /** A still drawn for this film, read inside the graph (FFmpeg's movie source) so the command stays short. */
    const stillPng = async (r: Raster) => {
      const label = `pg${stills++}`;
      graph.push(`movie=${await writePng(r)}[${label}]`);
      return label;
    };
    const still = (file: string) => ["-framerate", FPS, "-i", file];
    // A little longer than shown: FFmpeg lets an overlay go on its very last frame, so its end is left to `overlay`.
    const hold = (seconds: number | null) => `loop=loop=-1:size=1${seconds === null ? "" : `,trim=duration=${r3(seconds + 0.2)}`}`;
    // Not rounded to thousandths: 2.4667 for frame 74 (2.46666…) comes a frame late.
    const at = (start: number) => `setpts=PTS-STARTPTS+${(start + 1e-4).toFixed(6)}/TB`;
    // The picture held on its last frame for a moment, then cut to exactly n frames.
    const frames = (count: number) => `tpad=stop_mode=clone:stop=3,trim=end_frame=${count}`;

    // 1. The base film: the doctor's kept parts, framed and graded, and the cards, each for its frames in the chunk.
    const base: string[] = [];
    for (const [i, p] of pieces.entries()) {
      const from = Math.max(p.g, k0), to = Math.min(p.g + p.n, k1);
      if (to <= from) continue;
      const skip = from - p.g, take = to - from;
      if (p.kind === "seg") {
        const from = p.seg.from + skip / fpsNum;
        if (hw) {
          const seek = Math.max(0, from - 3);
          const k = input([...QSV_INPUT, "-ss", r3(seek), "-t", r3(from - seek + take / fpsNum + 0.5), "-an", "-i", f.raw]);
          graph.push(`[${k}:v]${framingChainQsv(settings.framing, W, H)},trim=start=${r3(from)},setpts=PTS-${r3(from)}/TB,setsar=1,fps=${FPS},${frames(take)},format=yuv420p${grade ? `,${grade}` : ""},setpts=PTS-STARTPTS[sv${i}]`);
        } else {
          const k = input(["-ss", r3(from), "-t", r3(take / fpsNum + 0.2), "-an", "-i", f.raw]);
          graph.push(`[${k}:v]${framingChain(settings.framing, W, H)},setsar=1,fps=${FPS},${frames(take)},format=yuv420p${grade ? `,${grade}` : ""},setpts=PTS-STARTPTS[sv${i}]`);
        }
        base.push(`[sv${i}]`);
      } else {
        const k = input(["-i", f.myth!.clips[p.card]]);
        graph.push(`[${k}:v]fps=${FPS},format=yuv420p,setsar=1,trim=start_frame=${skip},setpts=PTS-STARTPTS,${frames(take)},setpts=PTS-STARTPTS[cv${i}]`);
        base.push(`[cv${i}]`);
      }
    }
    graph.push(base.length > 1 ? `${base.join("")}concat=n=${base.length}:v=1:a=0[base]` : `${base[0]}null[base]`);

    let cur = "base";
    let step = 0;
    // Patient testimonial: the patient's face blurred throughout (before anything is laid over the picture). The mask
    // is made on the same frame grid, so the chunk takes its own frames of it.
    if (tm?.faceMask) {
      const mk = input(["-i", tm.faceMask]);
      graph.push(`[${mk}:v]trim=start_frame=${k0}:end_frame=${k1},setpts=PTS-STARTPTS[facemask]`, ...blurWhere("base", "facemask", W, H, "blurbase"));
      cur = "blurbase";
    }
    const overlay = (src: string, start: number, end: number, x = "0", y = "0") => {
      const next = `v${step++}`;
      // From the frame it starts on up to, not including, the one it ends on: the edges fall between two frames, so no
      // rounding shows it a frame late or early (b-roll, logo and text did, seen as a flicker at the cuts, 2026-12-17).
      const edge = 0.4 / fpsNum;
      graph.push(`[${cur}][${src}]overlay=x=${x}:y=${y}:eof_action=pass:enable='between(t,${(start - edge).toFixed(4)},${(end - edge).toFixed(4)})'[${next}]`);
      cur = next;
    };
    if (fadeFrames)
      for (const [i, p] of pieces.entries()) {
        const before = pieces[i - 1];
        if (before?.kind !== "seg" || p.g >= k1 || p.g + fadeFrames <= k0) continue;
        const skip = Math.max(0, k0 - p.g);
        const count = Math.min(p.g + Math.min(fadeFrames, p.n), k1) - p.g - skip;
        if (count <= 0) continue;
        const o = tail(before.seg.to, skip, count);
        const k = input(o.input);
        const start = (p.g + skip - k0) / fpsNum;
        graph.push(`[${k}:v]${o.chain},${fadeAway(skip)},${at(start)}[ds${i}]`);
        overlay(`ds${i}`, start, start + count / fpsNum);
      }
    // BG cut: the doctor zoomed in on. Read from the recording again and cut out there, so a 4K shot stays sharp; a
    // zoom over a cut in the speech is made part by part.
    for (const [zi, z] of (t.zooms ?? []).entries()) {
      const z0 = Math.round(z.start * fpsNum), z1 = Math.round(z.end * fpsNum);
      for (const [i, p] of pieces.entries()) {
        if (p.kind !== "seg") continue;
        const from = Math.max(z0, p.g, k0), to = Math.min(z1, p.g + p.n, k1);
        if (to <= from) continue;
        const count = to - from;
        const k = input(["-ss", r3(p.seg.from + (from - p.g) / fpsNum), "-t", r3(count / fpsNum + 0.2), "-an", "-i", f.raw]);
        const look = zoomFilters(z.push ? { count: z1 - z0, skip: from - z0 } : null);
        graph.push(
          `[${k}:v]fps=${FPS},${frames(count + 3)},${framingChainWith(settings.framing, W, H, look)},setsar=1,format=yuv420p${grade ? `,${grade}` : ""},setpts=PTS-STARTPTS,${at((from - k0) / fpsNum)}[zm${zi}_${i}]`,
        );
        overlay(`zm${zi}_${i}`, (from - k0) / fpsNum, (to - k0) / fpsNum);
      }
    }
    const brolls = t.brolls.filter(inChunk).map(local);

    // 2a. BG cut: b-roll fills the top of the frame behind the doctor, fading into the room, and slides down into
    //     place; the doctor, cut out with their mask, stays in front of it.
    const bgBrolls = bg ? brolls.filter((b) => f.brolls.some((x) => x.slide === b.slide)) : [];
    if (bg && bgBrolls.length) {
      const B = BGCUT.broll;
      const fade = await stillPng(brollFadeRaster());
      graph.push(`[${fade}]format=gray,split=${bgBrolls.length}${bgBrolls.map((_, i) => `[fade${i}]`).join("")}`);
      for (const [i, b] of bgBrolls.entries()) {
        const media = f.brolls.find((x) => x.slide === b.slide)!;
        const d = b.end - b.start;
        const photo = media.kind === "photo";
        const k = photo ? input(still(media.path)) : input(["-t", r3(d), "-i", media.path]);
        // Black bars baked into the clip are cut off first, so the picture itself covers the whole width of the top.
        const bars = await blackBorders(media.path, photo ? null : media.duration);
        const trim = bars ? `crop=${bars.w}:${bars.h}:${bars.x}:${bars.y},` : "";
        // Filling the band, with the editor's zoom and choice of which part shows (same numbers as the preview).
        const g = bgcutGeometry(media.frame, bars?.w ?? media.width ?? W, bars?.h ?? media.height ?? B.bottom);
        graph.push(
          `[${k}:v]${trim}${brollChain(g)},setsar=1,${photo ? `${STILL_TO_FILM},${hold(d)}` : `fps=${FPS},tpad=stop_mode=clone:stop=${Math.ceil(fpsNum * 1.5)},trim=end_frame=${Math.round(d * fpsNum) + 4},format=yuva420p`},setpts=PTS-STARTPTS[bc${i}]`,
          `[fade${i}]${hold(d)},setpts=PTS-STARTPTS[bf${i}]`,
          `[bc${i}][bf${i}]alphamerge,${at(b.start)}[b${i}]`,
        );
        overlay(`b${i}`, b.start, b.end, "0", `'-${B.bottom}*pow(1-min((t-${r3(b.start)})/${B.slideIn},1),3)'`);
        const matte = bg.mattes[b.slide];
        if (!matte) continue;
        // The doctor with the room taken out of the edge, frame for frame the film's, graded as the film is.
        const mk = input(["-i", matte.alpha]);
        const fk = input(["-i", matte.fg]);
        // Both timed by counting frames: the mask's file keeps whole milliseconds, so every third frame at 30 fps was given
        // the mask before it, and a moving head had a line of the room down one side.
        const counted = `settb=AVTB,setpts=N/(${FPS})/TB`;
        graph.push(
          `[${fk}:v]setsar=1,format=yuv420p${grade ? `,${grade}` : ""},${counted},tpad=stop_mode=clone:stop=3[fgt${i}]`,
          `[${mk}:v]format=gray,${counted},tpad=stop_mode=clone:stop=3[ma${i}]`,
          `[fgt${i}][ma${i}]alphamerge,${at(b.start)}[fg${i}]`,
        );
        overlay(`fg${i}`, b.start, b.end);
      }
    }

    // 2. B-roll, full screen by default.
    for (const [i, b] of (bg ? [] : brolls).entries()) {
      const media = f.brolls.find((x) => x.slide === b.slide);
      if (!media) continue;
      const d = b.end - b.start;
      const photo = media.kind === "photo";
      // Never looped: the timeline keeps each b-roll within its clip's length, so no footage plays twice.
      const k = photo ? input(still(media.path)) : input(["-t", r3(d), "-i", media.path]);
      // Same numbers as the editor's live preview (brollGeometry).
      const g = brollGeometry(media.frame, W, H, media.width ?? W, media.height ?? H);
      // Long videos: a graphic whose own text would sit under the subtitles is shown whole above them (left as framed
      // when the editor has moved or sized it).
      const fr = { ...DEFAULT_BROLL_FRAME, ...media.frame };
      const asFramed = Object.entries(DEFAULT_BROLL_FRAME).some(([key, v]) => Math.abs((fr as Record<string, number>)[key] - v) > 0.001);
      const fit = t.format === "long" && !asFramed ? await graphicFit(media.path, W, H, LONG_SUBTITLE.box.y1) : null;
      // A clip's last frame is held to the cut: one that ran out a frame early let the doctor flash up between two b-rolls.
      const whole = `tpad=stop_mode=clone:stop=${Math.ceil(fpsNum * 1.5)},trim=end_frame=${Math.max(1, Math.round(d * fpsNum)) + 4}`;
      if (fit) {
        const look = photo ? `${STILL_TO_FILM},${hold(d)}` : `fps=${FPS},${whole},format=yuva420p`;
        graph.push(`[${k}:v]${graphicFitChain(fit, W, H)},setsar=1,${look},${at(b.start)}[b${i}]`);
        overlay(`b${i}`, b.start, b.end);
        continue;
      }
      graph.push(`[${k}:v]${brollChain(g)},setsar=1,${photo ? "" : `fps=${FPS},`}${photo ? STILL_TO_FILM : `${whole},format=yuva420p`},${photo ? `${hold(d)},` : ""}${at(b.start)}[b${i}]`);
      overlay(`b${i}`, b.start, b.end, String(g.box.left), String(g.box.top));
    }

    // 3. Title cards (long videos): slide image under the template's window, headline on top.
    for (const [i, c] of t.titleCards.filter(inChunk).map(local).entries()) {
      if (storyLong) {
        // Text only over the dimmed doctor (no slide picture, no template), fading in.
        const r = storyLongTitleRaster(c.text);
        const k = await stillPng(r);
        graph.push(`[${k}]${STILL_TO_FILM},${hold(c.end - c.start)},fade=t=in:st=0:d=${DOCTOR_STORY_LONG.title.fadeIn}:alpha=1,${at(c.start)}[ct${i}]`);
        overlay(`ct${i}`, c.start, c.end, String(r.left), String(r.top));
        continue;
      }
      if (!m.titleTemplate) break;
      const [bx1, by1, bx2, by2] = m.titleTemplate.box;
      const d = c.end - c.start;
      const media = f.brolls.find((b) => b.slide === c.slide);
      if (media) {
        const photo = media.kind === "photo";
        const k = photo ? input(still(media.path)) : input(["-t", r3(d), "-i", media.path]);
        graph.push(`[${k}:v]scale=${bx2 - bx1}:${by2 - by1}:force_original_aspect_ratio=increase,crop=${bx2 - bx1}:${by2 - by1},setsar=1,${photo ? "" : `fps=${FPS},`}${photo ? STILL_TO_FILM : "format=yuva420p"},${photo ? `${hold(d)},` : ""}${at(c.start)}[ci${i}]`);
        overlay(`ci${i}`, c.start, c.end, String(bx1), String(by1));
      }
      if (media) {
        const tpl = input(["-stream_loop", "-1", "-t", r3(d), "-i", brandFile(m.titleTemplate.video)]);
        const mask = input(still(brandFile(m.titleTemplate.window)));
        graph.push(
          `[${mask}:v]format=gray,negate,scale=${W}:${H},${hold(d)}[cm${i}]`,
          `[${tpl}:v]scale=${W}:${H},fps=${FPS},format=yuva420p[ct${i}]`,
          `[ct${i}][cm${i}]alphamerge,${at(c.start)}[cta${i}]`,
        );
        overlay(`cta${i}`, c.start, c.end);
      } else {
        // No picture for the card (it is optional): the template's mint background alone, without the frame.
        const bgk = await stillPng(titleBackgroundRaster());
        graph.push(`[${bgk}]${STILL_TO_FILM},${hold(d)},${at(c.start)}[cta${i}]`);
        overlay(`cta${i}`, c.start, c.end);
      }
      const head = titleCardRaster(c.text, c.keywords ?? [], !!media);
      const hk = await stillPng(head);
      graph.push(`[${hk}]${STILL_TO_FILM},${hold(d)},${at(c.start)}[ch${i}]`);
      overlay(`ch${i}`, c.start, c.end, String(head.left), String(head.top));
    }

    // 4. Shorts gradient over the picture (speaker and b-roll). Not in Myth vs Fact or BG cut: their samples have none.
    if (t.format === "short" && !cards.length && !bg && !tm) {
      const g = gradientRaster(W, H);
      const k = await stillPng(g);
      graph.push(`[${k}]${STILL_TO_FILM},${hold(D)},${at(0)}[grad]`);
      overlay("grad", 0, D, String(g.left), String(g.top));
    }

    // 7. Text: Shorts slide in from the right; long videos show subtitle pages. Normal Shorts: drawn before the b-roll
    //    transitions, so a text moves with its shot (it is in one shot only, timeline.ts textInOneShot); elsewhere
    //    here, over them, staying still.
    const drawText = async () => {
      let ti = 0;
      for (const p of t.panels) {
        if (!inChunk(p)) continue;
        const q = local(p);
        if (t.format === "short") {
          const r = shortTextRaster(q.text, q.size, q.keywords, t.textColours ?? "lines", q.breakAt);
          const k = await stillPng(r);
          graph.push(`[${k}]${STILL_TO_FILM},${hold(q.end - q.start)},${at(q.start)}[tx${ti}]`);
          overlay(`tx${ti++}`, q.start, q.end, shortTextSlideX(r.left, q.start), String(r.top));
        } else {
          const pages = subtitlePages(q.text, q.size);
          const chars = pages.map((pg) => pg.join(" ").length);
          const total = chars.reduce((a, b) => a + b, 0) || 1;
          let s = q.start;
          for (const [j, pg] of pages.entries()) {
            const e = j === pages.length - 1 ? q.end : s + ((q.end - q.start) * chars[j]) / total;
            const r = subtitleRaster(pg, q.keywords, q.size);
            const k = await stillPng(r);
            graph.push(`[${k}]${STILL_TO_FILM},${hold(e - s)},${at(s)}[tx${ti}]`);
            overlay(`tx${ti++}`, s, e, String(r.left), String(r.top));
            s = e;
          }
        }
      }
    };
    if (t.textInShot) await drawText();
    // 5. B-roll cuts: a fast horizontal slide with mirrored edges and motion blur over the picture
    //    (Shorts 2, 31.18 s: the outgoing shot smears for 2 frames, the incoming one settles over 0.2 s).
    //    BG cut has none: its b-roll slides down behind the doctor and leaves on a light flash (a layer).
    //    Only the picture moves: logo, text, subtitles and name plate are laid over it afterwards and stay where they are.
    //    Counted in whole frames, so the movement turns on the very frame the picture changes: timed in seconds (0.08 s is
    //    2.4 frames at 30 fps) the new shot showed for a frame where the old one was still leaving.
    const here = slides.map((x) => Math.round(x * fpsNum) - k0);
    for (const [i, T] of here.entries()) {
      if (T <= 0 || T >= k1 - k0) continue;
      const lead = Math.max(1, Math.round(SLIDE.before * fpsNum));
      const a = Math.max(0, T - lead);
      // Another cut close behind: this one is over by the time that one starts.
      const b = Math.max(T + 1, Math.min(k1 - k0, T + Math.round(SLIDE.after * fpsNum), (here[i + 1] ?? Infinity) - lead));
      const c = T - a;
      const settle = SLIDE.settle * fpsNum;
      const x = `if(lt(n,${c}),${W}+${Math.round(SLIDE.out * W)}*pow((n+1)/${c},2),${W}-${Math.round(SLIDE.in * W)}*pow(1-min((n-${c})/${r3(settle)},1),3))`;
      const cmds: string[] = [];
      for (let u = 0; u < b - a; u++) {
        const sigma = u < c ? SLIDE.blurOut * ((u + 1) / c) : SLIDE.blurIn * Math.pow(Math.max(0, 1 - (u - c) / settle), 2);
        cmds.push(`${Math.max(0, (u - 0.4) / fpsNum).toFixed(4)} gblur@g${i} sigma ${Math.max(0.01, sigma).toFixed(2)}`);
      }
      // The outgoing shot's last look stays a moment, fading over the new one.
      const melt = Math.min(Math.round(SLIDE.fade * fpsNum), b - T);
      graph.push(
        `[${cur}]split[sb${i}][sw${i}]`,
        `[sw${i}]trim=start_frame=${a}:end_frame=${b},setpts=PTS-STARTPTS,split=3[sl${i}][sm${i}][sr${i}]`,
        `[sl${i}]hflip[slf${i}]`,
        `[sr${i}]hflip[srf${i}]`,
        `[slf${i}][sm${i}][srf${i}]hstack=3,crop=${W}:${H}:x='${x}':y=0,sendcmd=c='${cmds.join(";")}',gblur@g${i}=sigma=0.01:sigmaV=0.01,setsar=1,tpad=stop_mode=clone:stop=3${melt > 0 ? `,split[so${i}][sf${i}]` : `,${at(a / fpsNum)}[st${i}]`}`,
      );
      if (melt > 0)
        graph.push(
          `[so${i}]${at(a / fpsNum)}[st${i}]`,
          `[sf${i}]trim=start_frame=${c - 1}:end_frame=${c},loop=loop=${melt - 1}:size=1,setpts=(N+1)/(${FPS})/TB,format=yuva420p,fade=t=out:st=0:d=${r3((melt + 1) / fpsNum)}:alpha=1,${at(T / fpsNum)}[sg${i}]`,
        );
      cur = `sb${i}`;
      overlay(`st${i}`, a / fpsNum, b / fpsNum);
      if (melt > 0) overlay(`sg${i}`, T / fpsNum, (T + melt) / fpsNum);
    }
    // 6. Corner logo (logoStretches), still and sharp through the b-roll slides.
    for (const [i, s] of logoTimes.entries()) {
      const shown = { start: s.start, end: Math.min(t.duration, s.end + (s.fadeOut ? LOGO_FADE : 0)) };
      if (!inChunk(shown)) continue;
      const start = Math.max(0, shown.start - A), end = Math.min(D, shown.end - A);
      // No chunk starts or ends inside a fade, so each is wholly in this one or not at all.
      const fades = [
        ...(s.fadeIn && s.start > A - 1e-6 ? [`fade=t=in:st=0:d=${LOGO_FADE}:alpha=1`] : []),
        ...(s.fadeOut && s.end < A + D - 1e-6 ? [`fade=t=out:st=${r3(s.end - A - start)}:d=${LOGO_FADE}:alpha=1`] : []),
      ];
      const k = input(still(logo.file));
      graph.push(`[${k}:v]${STILL_TO_FILM},${hold(end - start)}${fades.length ? `,setpts=N/(${FPS})/TB,${fades.join(",")}` : ""},${at(start)}[lg${i}]`);
      overlay(`lg${i}`, start, end, String(logo.x), String(logo.y));
    }

    if (!t.textInShot) await drawText();

    // Myth vs Fact and testimonial subtitles: a few words at a time, over the doctor and b-roll alike.
    for (const [i, c] of (t.captions ?? []).filter(inChunk).map(local).entries()) {
      const r =
        t.captionStyle === "testimonial"
          ? testimonialCaptionRaster(c.text)
          : t.captionStyle === "testimonial-long"
            ? testimonialLongCaptionRaster(c.text)
            : storyLong
              ? subtitleRaster(subtitlePages(c.text)[0] ?? [c.text], [])
              : t.captionStyle === "guard"
                ? guardLineRaster(c.text)
                : captionRaster(c.text);
      const k = await stillPng(r);
      const length = c.end - c.start;
      const soft = Math.min(GUARD.fade, length / 3);
      const fades = t.captionStyle === "guard" ? `,setpts=N/(${FPS})/TB,fade=t=in:st=0:d=${r3(soft)}:alpha=1,fade=t=out:st=${r3(length - soft)}:d=${r3(soft)}:alpha=1` : "";
      graph.push(`[${k}]${STILL_TO_FILM},${hold(length)}${fades},${at(c.start)}[cap${i}]`);
      overlay(`cap${i}`, c.start, c.end, String(r.left), String(r.top));
    }

    // BG cut captions: this chunk's runs of looks, one picture per frame (links to the few pictures drawn).
    const mine = looks.filter((l) => l.f1 > k0 && l.f0 < k1).map((l) => ({ f0: Math.max(l.f0, k0) - k0, f1: Math.min(l.f1, k1) - k0, png: l.png }));
    if (mine.length && phraseBox) {
      const box = phraseBox;
      const empty = await writePng(rasterSvg("", { x1: box.left + 2, y1: box.top + 2, x2: box.left + box.width - 2, y2: box.top + box.height - 2 }));
      const dir = path.join(f.workDir, `captions-${k0}`);
      await mkdir(dir, { recursive: true });
      const frameFile = (x: number) => path.join(dir, `${String(x).padStart(6, "0")}.png`);
      // A link per frame (no copy); a copy where links are not allowed.
      const place = (png: string, x: number) => link(path.join(f.workDir, png), frameFile(x)).catch(() => copyFile(path.join(f.workDir, png), frameFile(x)));
      let x = 0;
      for (const l of mine) {
        for (; x < l.f0; x++) await place(empty, x);
        for (; x < l.f1; x++) await place(l.png, x);
      }
      // After the chunk's last caption the track ends and the overlay passes the film through.
      const k = input(["-framerate", FPS, "-start_number", "0", "-i", path.join(dir, "%06d.png")]);
      graph.push(`[${k}:v]${STILL_TO_FILM},setpts=PTS-STARTPTS[phr]`);
      overlay("phr", 0, D + 1, String(box.left), String(box.top));
    }

    // 8. Animated layers from later stages (the name plate, light flashes). Cuts in the speech are plain cuts.
    for (const [i, l] of layers.filter(inChunk).map(local).entries()) {
      const k = input(l.input);
      graph.push(`[${k}:v]${l.chain},${STILL_TO_FILM},${at(l.start)}[x${i}]`);
      overlay(`x${i}`, l.start, l.end, l.x ?? "0", l.y ?? "0");
    }

    graph.push(`[${cur}]format=yuv420p,setsar=1[vout]`);
    const extra = { frames: k1 - k0, fps: FPS, W, H, looks: mine };
    // Kept under the same name whichever way the recording was read: the two pictures differ only in the scalers.
    const key = `c-${await fingerprint(hw ? [] : args, hw ? [] : graph, f.workDir, extra)}`;
    return { args, graph, key: hw ? (await pictureJob(k0, k1, false)).key : key, hw } as Job & { hw: boolean };
  };

  // 9. End screen: straight cut. Patient testimonial: its #VoicesOfRecovery card (a still), held TESTIMONIAL.endCard
  //    seconds. Told by the doctor: "Stay tuned for Part n" before it.
  const endCard = tm?.endCard ?? null;
  const end = endCard ?? (await endScreen(f.hospital, t.format));
  const part = f.doctorStory?.partCard ?? null;
  const cardLength = tm?.endCardLength ?? TESTIMONIAL.endCard;
  const endDur = (endCard ? cardLength : (await probe(end)).duration) + (part?.length ?? 0);
  const endFrames = Math.max(1, Math.round(endDur * fpsNum));
  const endJob = async (): Promise<Job> => {
    const args: string[] = [];
    let n = 0;
    const input = (a: string[]) => (args.push(...a), n++);
    const ek = input(endCard ? ["-loop", "1", "-framerate", FPS, "-t", r3(cardLength), "-i", endCard] : ["-i", end]);
    // Kalyan and Mulund (Shorts and long): the corner logo stays on over the end screen, where it sat during the film;
    // their end-screen files have only the plain Fortis mark in the circle. Testimonials: on over the end card too.
    // The long #VoicesOfRecovery card carries the full Fortis logo itself: nothing over it (its sample).
    const endLogo = !(endCard && t.format === "long") && (logoOnEndScreen(f.hospital) || tm) ? input(["-framerate", FPS, "-i", logo.file]) : null;
    const graph = [
      `[${ek}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:white,setsar=1,fps=${FPS},${endCard ? "scale=out_color_matrix=bt709:out_range=tv," : ""}format=yuv420p${endLogo === null ? ",settb=AVTB[endv]" : "[endbg]"}`,
      ...(endLogo === null ? [] : [`[${endLogo}:v]${STILL_TO_FILM},loop=loop=-1:size=1[endlg]`, `[endbg][endlg]overlay=${logo.x}:${logo.y}:shortest=1,format=yuv420p,settb=AVTB[endv]`]),
    ];
    if (part) {
      const pk = input(["-i", part.file]);
      graph.push(
        `[${pk}:v]scale=${W}:${H},setsar=1,fps=${FPS},format=yuv420p,trim=duration=${r3(part.length)},setpts=PTS-STARTPTS,settb=AVTB[partv]`,
        `[partv][endv]concat=n=2:v=1:a=0,tpad=stop_mode=clone:stop=10,trim=end_frame=${endFrames}[vout]`,
      );
    } else if (fadeFrames && pieces.at(-1)?.kind === "seg") {
      // Guard of Honour: the last clip dissolves into the end screen, the corner logo going with it where it does not stay.
      const last = pieces.at(-1) as { seg: { to: number } };
      const o = tail(last.seg.to, 0, fadeFrames);
      const k = input(o.input);
      let src = `${k}:v`;
      graph.push(`[${src}]${o.chain}[lastv]`);
      src = "lastv";
      const lk = input(["-framerate", FPS, "-i", logo.file]);
      graph.push(`[${lk}:v]${STILL_TO_FILM},loop=loop=-1:size=1[lastlg]`, `[${src}][lastlg]overlay=${logo.x}:${logo.y}:shortest=1[lastl]`);
      graph.push(`[lastl]${fadeAway(0)},setpts=PTS-STARTPTS[fadev]`, `[endv][fadev]overlay=0:0:eof_action=pass,format=yuv420p,tpad=stop_mode=clone:stop=10,trim=end_frame=${endFrames}[vout]`);
    } else graph.push(`[endv]tpad=stop_mode=clone:stop=10,trim=end_frame=${endFrames}[vout]`);
    return { args, graph, key: `e-${await fingerprint(args, graph, f.workDir, { endFrames, FPS })}` };
  };
  const total = (filmFrames + endFrames) / fpsNum;

  // The picture: chunks whose fingerprint is kept from an earlier render are used as they are; the rest are made.
  const jobs: { job: Job; frames: number; cpu?: () => Promise<Job> }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [k0, k1] = [cuts[i], cuts[i + 1]];
    jobs.push({ job: await pictureJob(k0, k1), frames: k1 - k0, cpu: () => pictureJob(k0, k1, false) });
  }
  jobs.push({ job: await endJob(), frames: endFrames });
  const fileOf = (j: Job) => path.join(pieceDir, `${j.key}.mp4`);
  // A preview: the chunks its seconds fall in, and where the first of them starts.
  const win = f.window ? { start: Math.max(0, f.window.start), end: Math.min(total, f.window.end) } : null;
  const starts = [...cuts.slice(0, -1), filmFrames].map((k) => k / fpsNum);
  const ends = [...cuts.slice(1), filmFrames + endFrames].map((k) => k / fpsNum);
  const wanted = win ? jobs.filter((_, i) => ends[i] > win.start + 1e-6 && starts[i] < win.end - 1e-6) : jobs;
  const wantedFrom = win ? starts[jobs.indexOf(wanted[0])] : 0;
  const todo = wanted.filter((j) => !existsSync(fileOf(j.job)));
  lap(`picture planned (${jobs.length} chunks, ${todo.length} to make)`);

  // 10. Sound, the whole film in one pass: the voice at its level, music bed, question voice, whooshes, limiter.
  const snd = settings.sound;
  // The voice: with the background noise taken out by DeepFilterNet (made once per recording), else the recording's.
  // Myth vs Fact: only the gaps are cleaned, so no word of the doctor's is ever lowered.
  // Guard of Honour: music only, so there is no voice to clean or measure.
  const musicOnly = !!t.dissolve;
  // Every type since 2026-12-22 ("Stroke Can Change Your Life In Minutes": in a noisy room the cleaning took parts of the
  // doctor's words with the noise, and the voice broke up): only the gaps are cleaned; while the doctor speaks, the
  // recording is used (with some of the cleaned sound when the room is loud).
  const cleaned = snd.denoise && !musicOnly ? await keptVoice(f.raw) : null;
  // Myth vs Fact: the doctor's level evened out along the answers, so it stays beside the question voice's.
  const clean = f.myth?.voice ? await levelVoice(cleaned ?? f.raw, t.segments, path.join(f.workDir, "doctor-level.wav")) : cleaned;
  lap("clean voice");
  // Without DeepFilterNet installed, FFmpeg's spectral filter is the fallback.
  const nf = Math.max(-80, Math.min(-20, Math.round(f.analysis.floor)));
  const fallback = snd.denoise && !cleaned ? `afftdn=nr=12:nf=${nf},` : "";
  // Then the editor's clarity, tone and pitch; the level is measured after them.
  const pre = fallback + voiceTone(snd);
  // Brought to the house loudness, as far as it goes without breaking up.
  const level: VoiceLevel = musicOnly ? { gain: 0, loudness: -70, peak: -70, capped: false } : await voiceLevel(clean ?? f.raw, t.segments, VOICE_TARGET_LUFS[t.format], snd.level, pre, f.myth ? MYTH_LIMITER_WORK_DB : undefined);
  lap("voice level");
  const musicJob = async (): Promise<Job> => {
    const track = snd.music === "none" ? null : snd.music ? await pickMusic(total, snd.music) : (m.guardMusic ?? null);
    const args = track ? ["-stream_loop", "-1", "-i", brandFile(track.file)] : [];
    const gain = track ? GUARD.music + snd.musicLevel - (await musicLoudness(brandFile(track.file))) : 0;
    const graph = [
      track
        ? `[0:a]atrim=0:${r3(total)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${gain.toFixed(2)}dB,afade=t=in:d=0.5,afade=t=out:st=${r3(Math.max(0, total - 2))}:d=2,apad=whole_dur=${r3(total)},alimiter=limit=${LIMIT}:attack=1:release=50:level=false[aout]`
        : `anullsrc=r=48000:cl=stereo,atrim=0:${r3(total)}[aout]`,
    ];
    return { args, graph, key: `s-${await fingerprint(args, graph, f.workDir, { total })}` };
  };
  const soundJob = async (): Promise<Job> => {
    if (musicOnly) return musicJob();
    const args: string[] = [];
    let n = 0;
    const input = (a: string[]) => (args.push(...a), n++);
    const graph: string[] = [];
    // The speech on the same frame grid as the picture: each part exactly its frames long, 12 ms fades at every join;
    // silence under the cards.
    const speech: string[] = [];
    for (const [i, p] of pieces.entries()) {
      const samples = Math.round((p.n / fpsNum) * 48000);
      if (p.kind === "seg") {
        const k = input(["-ss", r3(p.seg.from), "-t", r3(p.d), "-vn", "-i", clean ?? f.raw]);
        const seconds = samples / 48000;
        graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=${samples},afade=t=in:d=${JOIN_FADE},afade=t=out:st=${r3(Math.max(0, seconds - JOIN_FADE))}:d=${JOIN_FADE}[sa${i}]`);
      } else graph.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${samples}[sa${i}]`);
      speech.push(`[sa${i}]`);
    }
    graph.push(speech.length > 1 ? `${speech.join("")}concat=n=${speech.length}:v=0:a=1[speech]` : `${speech[0]}anull[speech]`);
    // Ask the Expert: the doctor is not heard while the question voice asks.
    const asked = t.question?.voice && f.question?.voice ? { ...t.question, voice: t.question.voice } : null;
    const hush = asked ? `,volume=0:enable='between(t,${r3(asked.start)},${r3(asked.end)})'` : "";
    graph.push(`[speech]${voiceChain(level.gain, pre)}${hush},apad=whole_dur=${r3(total)}[sp]`);
    const speechLufs = Math.min(level.loudness, VOICE_CEILING_LUFS);
    const mix = ["[sp]"];
    // BG cut and Myth vs Fact have their own music, used unless a track is chosen in the Sound tab.
    const ownMusic = snd.music ? null : bg ? m.bgcutMusic : f.myth ? m.mythMusic : null;
    const track = snd.music === "none" ? null : (ownMusic ?? (await pickMusic(total, snd.music)));
    // The second of the track the film opens on (Myth vs Fact: where its sample does).
    const from = f.myth && m.mythMusic && track?.file === m.mythMusic.file ? (m.mythMusic.start ?? 0) : 0;
    if (track) {
      const mk = input(["-stream_loop", "-1", "-i", brandFile(track.file)]);
      const ml = await musicLoudness(brandFile(track.file));
      const db = (target: number) => Math.pow(10, (target - ml) / 20);
      const bed = db(speechLufs + MUSIC_BED_DB + snd.musicLevel);
      // The end-screen level is set from the part of the track that actually plays under it (tracks get louder
      // and quieter; the whole-track average was ≈ 4 dB off on Shorts 2).
      const trackLength = (await probe(brandFile(track.file))).duration;
      const endStart = trackLength > 0 ? t.duration % trackLength : t.duration;
      const endLength = Math.max(1, Math.min(endDur - 1.5, trackLength - endStart));
      const endMl = endLength >= 1 && trackLength > 0 ? await musicLoudness(brandFile(track.file), { start: endStart, duration: endLength }) : ml;
      const full = Math.pow(10, (Math.min(speechLufs + MUSIC_END_DB, MUSIC_END_MAX_LUFS) + snd.musicLevel - (endMl > -60 ? endMl : ml)) / 20);
      let lv =
        t.format === "short"
          ? `if(lt(t,${r3(t.duration)}),${bed.toFixed(5)},${bed.toFixed(5)}+(${full.toFixed(5)}-${bed.toFixed(5)})*min((t-${r3(t.duration)})/0.3,1))`
          : bed.toFixed(5);
      // BG cut: over the opening poster the music plays out, as loud as the doctor's voice will be (sample: −11.7 LUFS
      // for both), and drops to the bed in 0.1 s on the cut to the doctor (sample 4.98–5.09 s).
      const posterEnd = bg ? Math.max(0, ...cards.filter((c) => c.card.kind === "poster").map((c) => c.end)) : 0;
      if (posterEnd > 0) {
        const pl = await musicLoudness(brandFile(track.file), { start: 0, duration: Math.min(posterEnd, trackLength || posterEnd) });
        const poster = Math.pow(10, (speechLufs + snd.musicLevel - (pl > -60 ? pl : ml)) / 20);
        lv = `if(lt(t,${r3(posterEnd - 0.1)}),${poster.toFixed(5)},if(lt(t,${r3(posterEnd)}),${poster.toFixed(5)}+(${bed.toFixed(5)}-${poster.toFixed(5)})*(t-${r3(posterEnd - 0.1)})/0.1,${lv}))`;
      }
      // Myth vs Fact follows its sample: full from the first moment, low under the questions and the doctor, up again
      // on the end screen, and no long fade at either end.
      if (f.myth) {
        const opening = cards.find((c) => c.card.kind === "opening")?.end ?? 0;
        lv = await mythMusicLevels({ file: brandFile(track.file), length: trackLength, from, opening, speechEnd: t.duration, total, speech: speechLufs, adjust: snd.musicLevel });
      }
      const [fadeIn, fadeOut] = f.myth ? [0.05, 0.3] : [0.5, 1.5];
      graph.push(
        `[${mk}:a]atrim=${r3(from)}:${r3(from + total)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=eval=frame:volume='${lv}',afade=t=in:d=${fadeIn},afade=t=out:st=${r3(Math.max(0, total - fadeOut))}:d=${fadeOut}[mu]`,
      );
      mix.push("[mu]");
    }

    // Myth vs Fact: each question card plays its piece of the question voice, as loud as the doctor.
    const voiced = f.myth?.voice ? cards.filter((c) => c.card.kind === "question" && c.card.voice) : [];
    if (voiced.length) {
      const k = input(["-i", f.myth!.voice!]);
      const spoken = voiced.map((c) => (c.card as Extract<MythCard, { kind: "question" }>).voice!);
      const matched = await matchQuestions(f.myth!.voice!, spoken, { file: clean ?? f.raw, segments: t.segments }, speechLufs, LIMIT);
      const labels = voiced.map((_, i) => `[qv${i}]`);
      // Its pitch as set in the Sound tab (by hand, or matched to the doctor's).
      graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,${questionPitchFilter(snd.questionPitch)}asplit=${voiced.length}${labels.join("")}`);
      voiced.forEach((c, i) => {
        const v = (c.card as Extract<MythCard, { kind: "question" }>).voice!;
        // Never longer than the card, so the voice never runs over the doctor.
        const len = Math.min(v.to - v.from, c.end - c.start - QUESTION_CARD.voiceAt - 0.1);
        graph.push(
          `${labels[i]}atrim=start=${r3(v.from)}:duration=${r3(len)},asetpts=PTS-STARTPTS,${matched[i]},afade=t=out:st=${r3(Math.max(0, len - 0.05))}:d=0.05,adelay=${Math.round((c.start + QUESTION_CARD.voiceAt) * 1000)}:all=1[qvd${i}]`,
        );
        mix.push(`[qvd${i}]`);
      });
    }

    // Ask the Expert: the question voice, its speech only, from just after the shot starts; a little under the doctor
    // (the reference: ≈ 2.5 dB), never past the shot.
    if (asked) {
      const k = input(["-i", f.question!.voice]);
      const len = Math.max(0.1, Math.min(asked.voice.to - asked.voice.from, asked.end - asked.start - QUESTION.lead - 0.05));
      const [matched] = await matchQuestions(f.question!.voice, [asked.voice], { file: clean ?? f.raw, segments: t.segments }, speechLufs + QUESTION_UNDER_DB, LIMIT);
      graph.push(
        `[${k}:a]aresample=48000,aformat=channel_layouts=stereo,${questionPitchFilter(snd.questionPitch)}atrim=start=${r3(asked.voice.from)}:duration=${r3(len)},asetpts=PTS-STARTPTS,${matched},afade=t=in:d=0.02,afade=t=out:st=${r3(Math.max(0, len - 0.05))}:d=0.05,adelay=${Math.round((asked.start + QUESTION.lead) * 1000)}:all=1[askq]`,
      );
      mix.push("[askq]");
    }

    // Transition whoosh: one copy per doctor ↔ b-roll cut, its loudest moment on the cut; in Myth vs Fact as the
    // intro dives into the title and as each question card slides in, but not at its b-roll cuts: its sample has none
    // there, and it would cover the doctor's words. Testimonials cut straight, without one.
    const sfx = m.transitionSound;
    const cardWhooshes = cards.flatMap((c) => (c.card.kind === "opening" ? [c.start + OPENING.intro - 0.2] : c.card.kind === "question" ? [c.start + 0.15] : []));
    const times = snd.transitionSound && sfx && !tm ? [...(f.myth ? [] : slideTimes(t.brolls, t.duration)), ...cardWhooshes].sort((a, b) => a - b) : [];
    if (sfx && times.length) {
      const k = input(["-i", brandFile(sfx.file)]);
      const gain = Math.pow(10, (speechLufs + TRANSITION_DB - (await musicLoudness(brandFile(sfx.file)))) / 20);
      const labels = times.map((_, i) => `[sfx${i}]`);
      graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,${TRANSITION_EQ},volume=${gain.toFixed(5)},asplit=${times.length}${labels.join("")}`);
      times.forEach((tt, i) => {
        const when = Math.max(0, tt - sfx.peak);
        const skip = Math.max(0, sfx.peak - tt);
        graph.push(`${labels[i]}atrim=start=${r3(skip)},asetpts=PTS-STARTPTS,adelay=${Math.round(when * 1000)}:all=1[sfxd${i}]`);
        mix.push(`[sfxd${i}]`);
      });
    }
    graph.push(
      mix.length > 1
        ? `${mix.join("")}amix=inputs=${mix.length}:normalize=0:duration=first,alimiter=limit=${LIMIT}:attack=1:release=50:level=false[aout]`
        : `[sp]alimiter=limit=${LIMIT}:attack=1:release=50:level=false[aout]`,
    );
    return { args, graph, key: `s-${await fingerprint(args, graph, f.workDir, { total })}` };
  };
  const sound = await soundJob();
  const mixFile = path.join(pieceDir, `${sound.key}.wav`);
  lap("sound planned");

  // Progress: the frames of the chunks being made (the sound is quick).
  const toMake = todo.reduce((s, j) => s + j.frames, 0) || 1;
  const done = new Map<Job, number>();
  const report = () => f.onProgress?.(Math.min(0.97, [...done.values()].reduce((a, b) => a + b, 0) / toMake));
  const encode = async (job: Job, out: string, outArgs: string[], frames?: number) => {
    const script = path.join(f.workDir, `${job.key}.txt`);
    await writeFile(script, job.graph.join(";\n"));
    // Windows refuses a command over 32,767 characters: say so plainly rather than "spawn ENAMETOOLONG".
    const length = job.args.reduce((sum, a) => sum + a.length + 3, 0) + out.length + script.length + 400;
    if (length > 32_000) throw new Error("A part of the film has too many separate pieces for one render. Shorten it or remove some b-roll, then render again.");
    const tmp = `${out}.part${path.extname(out)}`;
    await ffmpeg([...job.args, "-filter_complex_script", script, ...outArgs, tmp], {
      cwd: f.workDir,
      onProgress: frames === undefined ? undefined : (s) => (done.set(job, Math.min(frames, s * fpsNum)), report()),
    });
    await rename(tmp, out);
  };
  await Promise.all([
    pool(todo, PARALLEL, async ({ job, frames, cpu }) => {
      const out = ["-map", "[vout]", "-an", ...VIDEO_CODEC, "-r", FPS, "-frames:v", String(frames)];
      // Read on the graphics chip: the frames keep their own times (see pictureJob). If the chip fails, the processor.
      if ((job as Job & { hw?: boolean }).hw) {
        try {
          await encode(job, fileOf(job), ["-copyts", ...out], frames);
        } catch {
          await encode(await cpu!(), fileOf(job), out, frames);
        }
      } else await encode(job, fileOf(job), out, frames);
      done.set(job, frames);
      report();
    }),
    existsSync(mixFile) ? Promise.resolve() : encode(sound, mixFile, ["-map", "[aout]", "-c:a", "pcm_f32le", "-ar", "48000", "-t", r3(total)]),
  ]);
  lap(`made ${todo.length} of ${jobs.length} chunks and the sound`);

  // A preview: its seconds of the chunks and the sound, at half size, quick to make and to send.
  if (win) {
    const list = path.join(f.workDir, "chunks.txt");
    await writeFile(list, wanted.map(({ job }) => `file '${fileOf(job).replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    const d = r3(win.end - win.start);
    await ffmpeg([
      "-f", "concat", "-safe", "0", "-i", list, "-i", mixFile,
      "-filter_complex", `[0:v]trim=start=${r3(win.start - wantedFrom)}:duration=${d},setpts=PTS-STARTPTS,scale=iw/2:-2[v];[1:a]atrim=start=${r3(win.start)}:duration=${d},asetpts=PTS-STARTPTS[a]`,
      "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", f.out,
    ]);
    f.onProgress?.(1);
    return {
      duration: total,
      voice: { ...level, denoise: clean ? ("deepfilter" as const) : fallback ? ("ffmpeg" as const) : null },
      hardware: qsv,
      pieces: { made: todo.length, reused: wanted.length - todo.length },
    };
  }

  // 11. The chunks joined as they are, the sound added; the thumbnail rides along as a cover picture.
  const list = path.join(f.workDir, "chunks.txt");
  await writeFile(list, jobs.map(({ job }) => `file '${fileOf(job).replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  const cover = f.thumbnail ? path.resolve(f.thumbnail) : null;
  await ffmpeg([
    "-f", "concat", "-safe", "0", "-i", list, "-i", mixFile, ...(cover ? ["-i", cover] : []),
    "-map", "0:v:0", "-map", "1:a:0",
    ...(cover ? ["-map", "2:v:0", "-c:v:1", "mjpeg", "-pix_fmt:v:1", "yuvj420p", "-disposition:v:1", "attached_pic"] : []),
    "-c:v:0", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-t", r3(total), "-movflags", "+faststart", f.out,
  ]);
  lap("joined");
  await keepUnderCeiling(f.out, mixFile, cover !== null, f.workDir);
  lap("ceiling check");
  f.onProgress?.(1);

  // Only this film's pieces are kept (the next render reuses what did not change).
  if (given.pieceDir) {
    const keep = new Set([...jobs.map(({ job }) => path.basename(fileOf(job))), path.basename(mixFile)]);
    for (const name of await readdir(pieceDir)) if (!keep.has(name)) await rm(path.join(pieceDir, name), { force: true });
  }
  return {
    duration: total,
    voice: { ...level, denoise: clean ? ("deepfilter" as const) : fallback ? ("ffmpeg" as const) : null },
    hardware: qsv,
    pieces: { made: todo.length, reused: jobs.length - todo.length },
  };
}
