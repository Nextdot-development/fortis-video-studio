import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { brandFile, endScreen, logoBox, manifest, pickMusic } from "@/lib/brand/assets";
import { logoOnEndScreen } from "@/lib/brand/hospitals";
import type { AudioAnalysis } from "@/lib/media/audio";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe, type Probe } from "@/lib/media/probe";
import { QSV_INPUT, qsvFor } from "@/lib/media/hwaccel";
import { cleanVoice, VOICE_TARGET_LUFS, voiceChain, voiceLevel, voiceTone, type VoiceLevel } from "@/lib/media/voice";
import { musicLoudness } from "./music";
import { captionRaster, gradientRaster, LONG_SUBTITLE, shortTextRaster, subtitlePages, subtitleRaster, titleCardRaster } from "./layouts";
import { BGCUT, brollFadeRaster, phraseRaster } from "./bgcut";
import { cardTimes, OPENING, QUESTION_CARD, type MythCard } from "./myth";
import { spliceTimeline } from "./myth-timeline";
import { graphicFit, graphicFitChain } from "./broll-fit";
import { brollGeometry } from "./broll-frame";
import { slideTimes } from "./transitions";
import { CANVAS, DEFAULT_BROLL_FRAME, filmFps, framingChain, framingChainQsv, lutyuv, smoothChain, type BrollFrame, type EditSettings } from "./settings";
import type { Raster } from "./text";
import type { Timeline } from "./timeline";

export { CANVAS };

const SLIDE_IN = { distance: 450, seconds: 0.5 };
const JOIN_FADE = 0.012;
/**
 * Measured on Shorts 2 (quietest moments vs median speech): the bed sits ≈ 14 dB under the voice where ours
 * sat ≈ 20 dB under at −12; −9 brings it close without crowding the voice. End screen: music ≈ 6 dB over it.
 */
const MUSIC_BED_DB = -9;
const MUSIC_END_DB = 6;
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
  short: { before: 0.08, after: 0.24, settle: 0.2, out: 0.25, in: 0.35, blurOut: 30, blurIn: 45 },
  /**
   * The long sample (28.9 s, 30 fps) is gentler: the outgoing shot smears for one frame, the incoming one starts only
   * ≈ 14 % of the width off and settles over ≈ 0.25 s under a strong blur. Shorts 2's wider slide looked jumpy in
   * long films (the mirrored edges doubled the corner logo).
   */
  long: { before: 0.04, after: 0.3, settle: 0.26, out: 0.1, in: 0.14, blurOut: 30, blurIn: 45 },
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
  /** Optional thumbnail image, embedded as the file's cover picture (players and file browsers show it). */
  thumbnail?: string | null;
  /** Extra overlay layers (the name plate) added by later stages. Times are the film's own (cards included). */
  extraLayers?: Layer[];
  /**
   * Myth vs Fact: one clip per card in timeline.myth.cards (myth-cards.ts), and the recording of the questions read
   * aloud (each card plays its own piece of it).
   */
  myth?: { clips: string[]; voice: string | null };
  /** BG cut: the doctor's mask (media/matte.ts) for each b-roll, by slide, and its own corner logo (bgcut.ts). */
  bgcut?: { mattes: Record<number, string>; logo: { file: string; x: number; y: number } };
  onProgress?: (fraction: number) => void;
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

type FilmResult = { duration: number; voice: VoiceLevel & { denoise: "deepfilter" | "ffmpeg" | null }; hardware: boolean };

/**
 * Renders the film. The doctor's recording is decoded and framed on the Intel graphics chip when it can be (see
 * qsvFor), else on the processor; if the chip fails mid-render the whole film is made again on the processor.
 */
export async function renderFilm(f: FilmInput): Promise<FilmResult> {
  const qsv = await qsvFor(f.raw, f.probe);
  if (!qsv) return renderFilmWith(f, false);
  try {
    return await renderFilmWith(f, true);
  } catch {
    return renderFilmWith(f, false);
  }
}

async function renderFilmWith(f: FilmInput, qsv: boolean): Promise<FilmResult> {
  const { settings } = f;
  // Myth vs Fact: everything below works in the film's own time, with the cards between the doctor's answers.
  const cards = f.myth && f.timeline.myth ? cardTimes(f.timeline.myth.cards) : [];
  if (cards.length && f.myth!.clips.length !== cards.length) throw new Error("The Myth vs Fact cards are not ready.");
  const t = cards.length ? spliceTimeline(f.timeline) : f.timeline;
  const { w: W, h: H } = CANVAS[t.format];
  const FPS = fpsOf(f.probe);
  const [fpsN, fpsD = "1"] = FPS.split("/");
  const fpsNum = Number(fpsN) / Number(fpsD);
  await mkdir(f.workDir, { recursive: true });
  const lap = stopwatch();
  let pngCount = 0;
  const writePng = async (r: Raster) => {
    const file = path.join(f.workDir, `o${pngCount++}.png`);
    await writeFile(file, r.png);
    return file;
  };

  const args: string[] = [];
  let n = 0;
  const input = (a: string[]) => {
    args.push(...a);
    return n++;
  };
  const graph: string[] = [];
  /**
   * A still image: read and decoded once, then repeated by the `loop` filter (`hold`), after any conversion or
   * scaling, so that work happens once instead of on every frame. (`-loop 1` re-read and decoded the file for
   * every frame of the film.)
   */
  const still = (file: string) => ["-framerate", FPS, "-i", file];
  const hold = (seconds: number | null) => `loop=loop=-1:size=1${seconds === null ? "" : `,trim=duration=${r3(seconds)}`}`;
  const at = (start: number) => `setpts=PTS-STARTPTS+${r3(start)}/TB`;

  // 1. Speaker segments: framed (zoom and position), graded, 12 ms audio fades at every join.
  const grade = [lutyuv(settings.colour), smoothChain(settings.colour)].filter(Boolean).join(",");
  // Pieces of the base film in order: the doctor's kept parts, with each card before the part it introduces.
  const segLabels: string[] = [];
  const cardLabel = (j: number) => {
    const c = cards[j];
    const k = input(["-i", f.myth!.clips[j]]);
    const d = r3(c.end - c.start);
    graph.push(
      `[${k}:v]fps=${FPS},format=yuv420p,setsar=1,trim=duration=${d},setpts=PTS-STARTPTS[cv${j}]`,
      `anullsrc=r=48000:cl=stereo,atrim=duration=${d}[ca${j}]`,
    );
    return `[cv${j}][ca${j}]`;
  };
  let placed = 0;
  let spoken = 0;
  // The voice: with the background noise taken out by DeepFilterNet (made once per recording), else the recording's.
  const snd = settings.sound;
  const clean = snd.denoise ? await cleanVoice(f.raw) : null;
  lap("clean voice");
  // Without DeepFilterNet installed, FFmpeg's spectral filter is the fallback.
  const nf = Math.max(-80, Math.min(-20, Math.round(f.analysis.floor)));
  const fallback = snd.denoise && !clean ? `afftdn=nr=12:nf=${nf},` : "";
  // Then the editor's clarity, tone and pitch; the level is measured after them.
  const pre = fallback + voiceTone(snd);
  // Brought to the house loudness, as far as it goes without breaking up.
  const level = await voiceLevel(clean ?? f.raw, t.segments, VOICE_TARGET_LUFS[t.format], snd.level, pre);
  lap("voice level");
  // On the graphics chip the recording is read once from the start and the kept parts are cut out by timestamp:
  // seeking a Quick Sync input (-ss) lands up to ~0.9 s off, which would put the lips out of step with the voice.
  // The parts are in time order, so each frame is either used or dropped as it passes.
  const ordered = t.segments.every((s, i) => i === 0 || s.from >= t.segments[i - 1].to - 0.001);
  if (qsv && !ordered) throw new Error("Kept parts out of order: rendering on the processor.");
  const whole = qsv ? input([...QSV_INPUT, "-t", r3(t.segments.at(-1)!.to + 0.5), "-an", "-i", f.raw]) : -1;
  if (qsv) graph.push(`[${whole}:v]${framingChainQsv(settings.framing, W, H)},split=${t.segments.length}${t.segments.map((_, i) => `[raw${i}]`).join("")}`);
  t.segments.forEach((s, i) => {
    const d = s.to - s.from;
    while (placed < cards.length && cards[placed].card.at <= spoken + 0.001) segLabels.push(cardLabel(placed++));
    spoken += d;
    const k = qsv ? -1 : input(["-ss", r3(s.from), "-t", r3(d), "-i", f.raw]);
    const a = clean ? input(["-ss", r3(s.from), "-t", r3(d), "-i", clean]) : qsv ? input(["-ss", r3(s.from), "-t", r3(d), "-vn", "-i", f.raw]) : k;
    const picture = qsv ? `[raw${i}]trim=start=${r3(s.from)}:end=${r3(s.to)},setpts=PTS-${r3(s.from)}/TB` : `[${k}:v]${framingChain(settings.framing, W, H)}`;
    graph.push(
      `${picture},setsar=1,fps=${FPS},format=yuv420p${grade ? `,${grade}` : ""}[sv${i}]`,
      `[${a}:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=${JOIN_FADE},afade=t=out:st=${r3(Math.max(0, d - JOIN_FADE))}:d=${JOIN_FADE}[sa${i}]`,
    );
    segLabels.push(`[sv${i}][sa${i}]`);
  });
  while (placed < cards.length) segLabels.push(cardLabel(placed++));
  graph.push(`${segLabels.join("")}concat=n=${segLabels.length}:v=1:a=1[base][speech]`);

  let cur = "base";
  let step = 0;
  const overlay = (src: string, start: number, end: number, x = "0", y = "0") => {
    const next = `v${step++}`;
    graph.push(`[${cur}][${src}]overlay=x=${x}:y=${y}:eof_action=pass:enable='between(t,${r3(start)},${r3(end)})'[${next}]`);
    cur = next;
  };

  // 2a. BG cut: b-roll fills the top of the frame behind the doctor, fading into the room, and slides down into
  //     place; the doctor, cut out with their mask, stays in front of it.
  const bg = f.bgcut;
  const bgBrolls = bg ? t.brolls.filter((b) => f.brolls.some((m) => m.slide === b.slide)) : [];
  if (bg && bgBrolls.length) {
    const B = BGCUT.broll;
    // A copy of the doctor's picture for each b-roll that has a mask (the doctor in front of it).
    const masked = bgBrolls.flatMap((b, i) => (bg.mattes[b.slide] ? [i] : []));
    if (masked.length) {
      graph.push(`[base]split=${masked.length + 1}[bgbase]${masked.map((i) => `[fgsrc${i}]`).join("")}`);
      cur = "bgbase";
    }
    const fade = input(still(await writePng(brollFadeRaster())));
    graph.push(`[${fade}:v]format=gray,split=${bgBrolls.length}${bgBrolls.map((_, i) => `[fade${i}]`).join("")}`);
    for (const [i, b] of bgBrolls.entries()) {
      const media = f.brolls.find((m) => m.slide === b.slide)!;
      const d = b.end - b.start;
      const photo = media.kind === "photo";
      const k = photo ? input(still(media.path)) : input(["-t", r3(d), "-i", media.path]);
      graph.push(
        `[${k}:v]scale=${W}:${B.bottom}:force_original_aspect_ratio=increase,crop=${W}:${B.bottom},setsar=1,${photo ? `${STILL_TO_FILM},${hold(d)}` : `fps=${FPS},format=yuva420p`},setpts=PTS-STARTPTS[bc${i}]`,
        `[fade${i}]${hold(d)},setpts=PTS-STARTPTS[bf${i}]`,
        `[bc${i}][bf${i}]alphamerge,${at(b.start)}[b${i}]`,
      );
      overlay(`b${i}`, b.start, b.end, "0", `'-${B.bottom}*pow(1-min((t-${r3(b.start)})/${B.slideIn},1),3)'`);
      const matte = bg.mattes[b.slide];
      if (!matte) continue;
      const mk = input(["-i", matte]);
      graph.push(
        `[fgsrc${i}]trim=start=${r3(b.start)}:end=${r3(b.end)},setpts=PTS-STARTPTS,format=yuv420p[fgt${i}]`,
        `[${mk}:v]scale=${W}:${H}:flags=bicubic,format=gray,gblur=sigma=1.2,setpts=PTS-STARTPTS[ma${i}]`,
        `[fgt${i}][ma${i}]alphamerge,${at(b.start)}[fg${i}]`,
      );
      overlay(`fg${i}`, b.start, b.end);
    }
  }

  // 2. B-roll, full screen by default.
  for (const [i, b] of (bg ? [] : t.brolls).entries()) {
    const media = f.brolls.find((m) => m.slide === b.slide);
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
    if (fit) {
      const look = photo ? `${STILL_TO_FILM},${hold(d)}` : `fps=${FPS},format=yuva420p`;
      graph.push(`[${k}:v]${graphicFitChain(fit, W, H)},setsar=1,${look},${at(b.start)}[b${i}]`);
      overlay(`b${i}`, b.start, b.end);
      continue;
    }
    graph.push(`[${k}:v]${brollChain(g)},setsar=1,${photo ? "" : `fps=${FPS},`}${photo ? STILL_TO_FILM : "format=yuva420p"},${photo ? `${hold(d)},` : ""}${at(b.start)}[b${i}]`);
    overlay(`b${i}`, b.start, b.end, String(g.box.left), String(g.box.top));
  }

  // 3. Title cards (long videos): slide image under the template's window, headline on top.
  const m = await manifest();
  for (const [i, c] of t.titleCards.entries()) {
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
    const tpl = input(["-stream_loop", "-1", "-t", r3(d), "-i", brandFile(m.titleTemplate.video)]);
    const mask = input(still(brandFile(m.titleTemplate.window)));
    graph.push(
      `[${mask}:v]format=gray,negate,scale=${W}:${H},${hold(d)}[cm${i}]`,
      `[${tpl}:v]scale=${W}:${H},fps=${FPS},format=yuva420p[ct${i}]`,
      `[ct${i}][cm${i}]alphamerge,${at(c.start)}[cta${i}]`,
    );
    overlay(`cta${i}`, c.start, c.end);
    const head = titleCardRaster(c.text);
    const hk = input(still(await writePng(head)));
    graph.push(`[${hk}:v]${STILL_TO_FILM},${hold(d)},${at(c.start)}[ch${i}]`);
    overlay(`ch${i}`, c.start, c.end, String(head.left), String(head.top));
  }

  // 4. Shorts gradient over the picture (speaker and b-roll). Not in Myth vs Fact or BG cut: their samples have none.
  if (t.format === "short" && !cards.length && !bg) {
    const g = gradientRaster(W, H);
    const k = input(still(await writePng(g)));
    graph.push(`[${k}:v]${STILL_TO_FILM},${hold(t.duration)},${at(0)}[grad]`);
    overlay("grad", 0, t.duration, String(g.left), String(g.top));
  }

  // 5. Corner logo, hidden while b-roll or a title card fills the screen (BG cut: its own small logo box, hidden
  //    under b-roll and the poster).
  const logo = bg ? bg.logo : await logoBox(f.hospital, t.format);
  const hidden = [
    ...t.brolls.filter((b) => {
      const fr = { ...DEFAULT_BROLL_FRAME, ...f.brolls.find((m) => m.slide === b.slide)?.frame };
      return bg || fr.scale >= 0.99;
    }),
    ...t.titleCards,
    ...(bg ? cards.filter((c) => c.card.kind === "poster") : []),
  ];
  for (const [i, s] of visibleStretches(t.duration, hidden).entries()) {
    const k = input(still(logo.file));
    graph.push(`[${k}:v]${STILL_TO_FILM},${hold(s.end - s.start)},${at(s.start)}[lg${i}]`);
    overlay(`lg${i}`, s.start, s.end, String(logo.x), String(logo.y));
  }

  // 6. Text: Shorts slide in from the right; long videos show subtitle pages.
  let ti = 0;
  for (const p of t.panels) {
    if (t.format === "short") {
      const r = shortTextRaster(p.text, p.size, p.keywords);
      const k = input(still(await writePng(r)));
      graph.push(`[${k}:v]${STILL_TO_FILM},${hold(p.end - p.start)},${at(p.start)}[tx${ti}]`);
      const x = `'${r.left}+${SLIDE_IN.distance}*pow(1-min((t-${r3(p.start)})/${SLIDE_IN.seconds},1),3)'`;
      overlay(`tx${ti++}`, p.start, p.end, x, String(r.top));
    } else {
      const pages = subtitlePages(p.text, p.size);
      const chars = pages.map((pg) => pg.join(" ").length);
      const total = chars.reduce((a, b) => a + b, 0) || 1;
      let s = p.start;
      for (const [j, pg] of pages.entries()) {
        const e = j === pages.length - 1 ? p.end : s + ((p.end - p.start) * chars[j]) / total;
        const r = subtitleRaster(pg, p.keywords, p.size);
        const k = input(still(await writePng(r)));
        graph.push(`[${k}:v]${STILL_TO_FILM},${hold(e - s)},${at(s)}[tx${ti}]`);
        overlay(`tx${ti++}`, s, e, String(r.left), String(r.top));
        s = e;
      }
    }
  }

  // Myth vs Fact subtitles: a few words at a time, over the doctor and b-roll alike.
  for (const [i, c] of (t.captions ?? []).entries()) {
    const r = captionRaster(c.text);
    const k = input(still(await writePng(r)));
    graph.push(`[${k}:v]${STILL_TO_FILM},${hold(c.end - c.start)},${at(c.start)}[cap${i}]`);
    overlay(`cap${i}`, c.start, c.end, String(r.left), String(r.top));
  }

  // BG cut captions: each word appears as it is said, the phrase's key word large and yellow.
  let pi = 0;
  for (const p of t.phrases ?? []) {
    const texts = p.words.map((w) => w.text);
    for (let k = 1; k <= p.words.length; k++) {
      const s = p.words[k - 1].start;
      const e = k < p.words.length ? p.words[k].start : p.end;
      if (e - s < 0.02) continue;
      const r = phraseRaster(texts, p.hero, k);
      const n = input(still(await writePng(r)));
      graph.push(`[${n}:v]${STILL_TO_FILM},${hold(e - s)},${at(s)}[ph${pi}]`);
      overlay(`ph${pi++}`, s, e, String(r.left), String(r.top));
    }
  }

  // 7. Animated layers from later stages (the name plate). Cuts in the doctor's speech are plain straight cuts.
  for (const [i, l] of (f.extraLayers ?? []).entries()) {
    const k = input(l.input);
    graph.push(`[${k}:v]${l.chain},${STILL_TO_FILM},${at(l.start)}[x${i}]`);
    overlay(`x${i}`, l.start, l.end, l.x ?? "0", l.y ?? "0");
  }

  // 8. B-roll cuts: a fast horizontal slide with mirrored edges and motion blur over the whole frame
  //    (Shorts 2, 31.18 s: the outgoing shot smears for 2 frames, the incoming one settles over 0.2 s).
  //    BG cut has none: its b-roll slides down behind the doctor and leaves on a light flash (added by renderEdit).
  const SLIDE = SLIDES[t.format];
  for (const [i, T] of (bg ? [] : slideTimes(t.brolls, t.duration)).entries()) {
    const a = Math.max(0, T - SLIDE.before);
    const b = Math.min(t.duration, T + SLIDE.after);
    const c = T - a;
    const step = 1 / fpsNum;
    // Both outgoing frames are already smeared in the sample, so the ramp reaches half way on the first one.
    const x = `if(lt(t,${r3(c)}),${W}+${Math.round(SLIDE.out * W)}*(t+${r3(step)})/${r3(c)},${W}-${Math.round(SLIDE.in * W)}*pow(1-min((t-${r3(c)})/${SLIDE.settle},1),3))`;
    const cmds: string[] = [];
    for (let u = 0; u < b - a + step / 2; u += step) {
      const sigma = u < c ? SLIDE.blurOut * Math.min(1, (u + step) / c) : SLIDE.blurIn * Math.pow(Math.max(0, 1 - (u - c) / SLIDE.settle), 2);
      cmds.push(`${u.toFixed(3)} gblur@g${i} sigma ${Math.max(0.01, sigma).toFixed(2)}`);
    }
    graph.push(
      `[${cur}]split[sb${i}][sw${i}]`,
      `[sw${i}]trim=start=${r3(a)}:end=${r3(b)},setpts=PTS-STARTPTS,split=3[sl${i}][sm${i}][sr${i}]`,
      `[sl${i}]hflip[slf${i}]`,
      `[sr${i}]hflip[srf${i}]`,
      `[slf${i}][sm${i}][srf${i}]hstack=3,crop=${W}:${H}:x='${x}':y=0,sendcmd=c='${cmds.join(";")}',gblur@g${i}=sigma=0.01:sigmaV=0.01,setsar=1,${at(a)}[st${i}]`,
    );
    cur = `sb${i}`;
    overlay(`st${i}`, a, b);
  }

  // 9. End screen: straight cut.
  const end = await endScreen(f.hospital, t.format);
  const ek = input(["-i", end]);
  // Kalyan and Mulund (Shorts and long): the corner logo stays on over the end screen, where it sat during the film;
  // their end-screen files have only the plain Fortis mark in the circle.
  const endLogo = logoOnEndScreen(f.hospital) ? input(still(logo.file)) : null;
  graph.push(
    `[${cur}]settb=AVTB,setsar=1[main]`,
    `[${ek}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:white,setsar=1,fps=${FPS},format=yuv420p${endLogo === null ? ",settb=AVTB[endv]" : "[endbg]"}`,
    ...(endLogo === null ? [] : [`[${endLogo}:v]${STILL_TO_FILM},${hold(null)}[endlg]`, `[endbg][endlg]overlay=${logo.x}:${logo.y}:shortest=1,format=yuv420p,settb=AVTB[endv]`]),
    `[main][endv]concat=n=2:v=1:a=0[vout]`,
  );
  const endDur = (await probe(end)).duration;
  const total = t.duration + endDur;

  // 9. Sound: the voice at its level, music bed, limiter so it never clips.
  graph.push(`[speech]${voiceChain(level.gain, pre)},apad=whole_dur=${r3(total)}[sp]`);
  const speechLufs = Math.min(level.loudness, VOICE_CEILING_LUFS);
  const mix = ["[sp]"];
  const track = snd.music === "none" ? null : await pickMusic(total, snd.music);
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
    const level =
      t.format === "short"
        ? `'if(lt(t,${r3(t.duration)}),${bed.toFixed(5)},${bed.toFixed(5)}+(${full.toFixed(5)}-${bed.toFixed(5)})*min((t-${r3(t.duration)})/0.3,1))'`
        : bed.toFixed(5);
    graph.push(
      `[${mk}:a]atrim=0:${r3(total)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=eval=frame:volume=${level},afade=t=in:d=0.5,afade=t=out:st=${r3(Math.max(0, total - 1.5))}:d=1.5[mu]`,
    );
    mix.push("[mu]");
  }

  // Myth vs Fact: each question card plays its piece of the question voice, as loud as the doctor.
  const voiced = f.myth?.voice ? cards.filter((c) => c.card.kind === "question" && c.card.voice) : [];
  if (voiced.length) {
    const k = input(["-i", f.myth!.voice!]);
    const gain = Math.pow(10, (speechLufs - (await musicLoudness(f.myth!.voice!))) / 20);
    const labels = voiced.map((_, i) => `[qv${i}]`);
    graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${gain.toFixed(5)},asplit=${voiced.length}${labels.join("")}`);
    voiced.forEach((c, i) => {
      const v = (c.card as Extract<MythCard, { kind: "question" }>).voice!;
      // Never longer than the card, so the voice never runs over the doctor.
      const len = Math.min(v.to - v.from, c.end - c.start - QUESTION_CARD.voiceAt - 0.1);
      graph.push(
        `${labels[i]}atrim=start=${r3(v.from)}:duration=${r3(len)},asetpts=PTS-STARTPTS,afade=t=out:st=${r3(Math.max(0, len - 0.05))}:d=0.05,adelay=${Math.round((c.start + QUESTION_CARD.voiceAt) * 1000)}:all=1[qvd${i}]`,
      );
      mix.push(`[qvd${i}]`);
    });
  }

  // Transition whoosh: one copy per doctor ↔ b-roll cut, its loudest moment on the cut; in Myth vs Fact also as the
  // intro dives into the title and as each question card slides in.
  const sfx = (await manifest()).transitionSound;
  const cardWhooshes = cards.flatMap((c) => (c.card.kind === "opening" ? [c.start + OPENING.intro - 0.2] : c.card.kind === "question" ? [c.start + 0.15] : []));
  const times = snd.transitionSound && sfx ? [...slideTimes(t.brolls, t.duration), ...cardWhooshes].sort((a, b) => a - b) : [];
  if (sfx && times.length) {
    const k = input(["-i", brandFile(sfx.file)]);
    const gain = Math.pow(10, (speechLufs + TRANSITION_DB - (await musicLoudness(brandFile(sfx.file)))) / 20);
    const labels = times.map((_, i) => `[sfx${i}]`);
    graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,${TRANSITION_EQ},volume=${gain.toFixed(5)},asplit=${times.length}${labels.join("")}`);
    times.forEach((tt, i) => {
      const at = Math.max(0, tt - sfx.peak);
      const skip = Math.max(0, sfx.peak - tt);
      graph.push(`${labels[i]}atrim=start=${r3(skip)},asetpts=PTS-STARTPTS,adelay=${Math.round(at * 1000)}:all=1[sfxd${i}]`);
      mix.push(`[sfxd${i}]`);
    });
  }
  graph.push(
    mix.length > 1
      ? `${mix.join("")}amix=inputs=${mix.length}:normalize=0:duration=first,alimiter=limit=${LIMIT}:attack=1:release=50:level=false,asplit=2[aout][mixout]`
      : `[sp]alimiter=limit=${LIMIT}:attack=1:release=50:level=false,asplit=2[aout][mixout]`,
  );

  // The thumbnail rides along as a cover picture: a separate still stream, never part of the film itself.
  const cover = f.thumbnail ? input(["-i", f.thumbnail]) : null;

  const script = path.join(f.workDir, "graph.txt");
  lap(`graph built (${qsv ? "Intel graphics" : "processor"})`);
  const mixFile = path.join(f.workDir, "mix.wav");
  await writeFile(script, graph.join(";\n"));
  await ffmpeg(
    [
      ...args,
      "-filter_complex_script", script,
      "-map", "[vout]", "-map", "[aout]",
      ...(cover === null ? [] : ["-map", `${cover}:v:0`, "-c:v:1", "mjpeg", "-pix_fmt:v:1", "yuvj420p", "-disposition:v:1", "attached_pic"]),
      "-c:v:0", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt:v:0", "yuv420p", "-r:v:0", FPS,
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
      "-t", r3(total), "-movflags", "+faststart", f.out,
      // The same mix, uncompressed, in case the AAC sound has to be made again a little quieter (below).
      "-map", "[mixout]", "-c:a", "pcm_f32le", "-t", r3(total), mixFile,
    ],
    { onProgress: (s) => f.onProgress?.(Math.min(1, s / total)) },
  );
  lap("encode");
  await keepUnderCeiling(f.out, mixFile, cover !== null, f.workDir);
  lap("ceiling check");
  return { duration: total, voice: { ...level, denoise: clean ? ("deepfilter" as const) : fallback ? ("ffmpeg" as const) : null }, hardware: qsv };
}
