import { existsSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { db, json } from "@/lib/db";
import { getEdit, updateEdit, type Broll, type Edit, type Recording } from "@/lib/edits";
import { createJob, runJob } from "@/lib/jobs";
import { analyseAudio, silences, type AudioAnalysis } from "@/lib/media/audio";
import { probe, type Probe } from "@/lib/media/probe";
import { transcribe, whisperAvailable, type Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { dir, insideStorage, newPath } from "@/lib/storage";
import { cleanVoice } from "@/lib/media/voice";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { fpsOf, renderFilm, type FilmBroll } from "./film";
import { leakLayers } from "./leak";
import { bgcutLogo, stripLayer } from "./bgcut";
import { bgcutTimeline } from "./bgcut-timeline";
import { jumpTimes } from "./transitions";
import { makeMatte, matteAvailable, MATTE } from "@/lib/media/matte";
import type { Layer } from "./film";
import { cardTimes, splitVoice, toFinal, type MythSettings } from "./myth";
import { mythCardClips, posterClip } from "./myth-cards";
import { mythTimeline } from "./myth-timeline";
import { plateLayer } from "./plate";
import { FILM_MIN, framingChain, rateValue, withDefaults, type EditSettings } from "./settings";
import { buildTimeline, type Format, type Segment, type Timeline } from "./timeline";

/**
 * The intro card's photo when none was given: a square around the doctor's face from a frame one second into the
 * first answer, framed as the film frames the doctor: the head usually sits left of centre, about 40 % down a Shorts frame
 * (no face detection, so an uploaded photo is better).
 */
async function photoFromRecording(raw: string, at: number, settings: EditSettings, dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, "doctor.jpg");
  await ffmpeg(["-ss", (at + 1).toFixed(3), "-i", raw, "-frames:v", "1", "-vf", `${framingChain(settings.framing, 1080, 1920)},crop=600:600:150:460`, "-q:v", "2", file]);
  return file;
}

type StoredAnalysis = Omit<AudioAnalysis, "levels">;

/** Audio analysis of a recording, computed once and kept with it. */
export async function recordingAnalysis(rec: Recording): Promise<StoredAnalysis> {
  const [row] = await (await db()).query<{ analysis: StoredAnalysis | null }>("select analysis from recordings where id = $1", [rec.id]);
  if (row?.analysis) return row.analysis;
  if (!rec.path) throw new Error("The raw recording has been deleted.");
  const { levels: _levels, ...analysis } = await analyseAudio(rec.path);
  void _levels;
  await (await db()).query("update recordings set analysis = $2::text::jsonb where id = $1", [rec.id, json(analysis)]);
  return analysis;
}

/**
 * Words spoken in a recording, transcribed once with whisper.cpp and kept with it. Null when whisper.cpp is not
 * installed or fails: the edit then works from the pauses alone, as before.
 */
export async function recordingTranscript(rec: Recording, onProgress?: (fraction: number) => void, again = false): Promise<Word[] | null> {
  const [row] = await (await db()).query<{ transcript: Word[] | null }>("select transcript from recordings where id = $1", [rec.id]);
  if (row?.transcript && !(again && rec.path)) return row.transcript;
  if (!rec.path || !whisperAvailable()) return null;
  try {
    const words = await transcribe(rec.path, path.join(await dir("tmp"), `whisper-${rec.id}`), onProgress);
    await (await db()).query("update recordings set transcript = $2::text::jsonb where id = $1", [rec.id, json(words)]);
    return words;
  } catch (err) {
    console.error(`Transcription failed for recording ${rec.id}:`, err);
    return null;
  }
}

const EMPTY_PLAN: Plan = {
  title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
  start: null, end: null, cuts: [], blocks: [], mode: "table", links: [], problems: [], warnings: [],
};

/**
 * B-roll that is present, each file once: when the same clip was chosen for two slides (same Drive file, or the same
 * upload), only the first slide uses it, so no clip is shown twice.
 */
export function distinctBrolls<T extends Pick<Broll, "slide" | "path" | "source_url" | "original_name" | "duration">>(brolls: T[]): T[] {
  const seen = new Set<string>();
  return [...brolls]
    .filter((b) => b.path)
    .sort((a, b) => a.slide - b.slide)
    .filter((b) => {
      const key = b.source_url ? `url:${b.source_url}` : `file:${b.original_name}:${b.duration ?? "photo"}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** The Myth vs Fact settings of an edit (questions, voice, photo); empty for other edits. */
export function mythSettings(edit: Pick<Edit, "settings">): MythSettings {
  const m = (edit.settings as { myth?: Partial<MythSettings> } | null)?.myth;
  return { questions: Array.isArray(m?.questions) ? m.questions : [], voice: m?.voice ?? null, photo: m?.photo ?? null };
}

/** Each question's piece of the question voice; null without a voice file (or one that is missing). */
async function voicePieces(voice: string | null | undefined, count: number) {
  if (!voice || !insideStorage(voice) || !existsSync(voice)) return null;
  const duration = (await probe(voice)).duration;
  const gaps = (await silences(voice)).map((p) => ({ start: p.start, end: Math.min(p.end, duration) }));
  const pieces = splitVoice(gaps, duration, count);
  return pieces ?? Array.from({ length: count }, () => null);
}

/** Builds the default timeline from the plan, the pauses and the b-roll that is present. */
export async function defaultTimeline(edit: Edit & { brolls: Broll[]; recording: Recording | null }): Promise<Timeline> {
  if (!edit.recording) throw new Error("The recording is not ready.");
  const analysis = await recordingAnalysis(edit.recording);
  const distinct = distinctBrolls(edit.brolls);
  const common = {
    pauses: analysis.pauses,
    duration: edit.recording.duration ?? 0,
    slidesWithMedia: distinct.map((b) => b.slide),
    brollLength: Object.fromEntries(edit.brolls.filter((b) => b.path && b.kind === "video" && b.duration).map((b) => [b.slide, b.duration!])),
    brollAt: Object.fromEntries(
      edit.brolls.flatMap((b) => {
        const at = (b.settings as { at?: { from: number; to: number } | null } | null)?.at;
        return b.path && at ? [[b.slide, at]] : [];
      }),
    ),
    segments: (edit.settings as { segments?: Segment[] } | null)?.segments ?? null,
    tidy: (edit.settings as { tidy?: boolean } | null)?.tidy !== false,
  };
  if (edit.kind === "myth-fact") {
    const myth = mythSettings(edit);
    return mythTimeline({
      ...common,
      myth,
      plan: edit.plan,
      words: edit.recording.transcript ?? null,
      voice: await voicePieces(myth.voice, myth.questions.filter((q) => q.text.trim()).length),
    });
  }
  if (edit.kind === "bg-cut") {
    return bgcutTimeline({
      ...common,
      plan: edit.plan ?? EMPTY_PLAN,
      words: edit.recording.transcript ?? null,
      plateAt: (edit.settings as { plate?: { from: number; to: number } | null } | null)?.plate ?? null,
      poster: !!edit.thumbnail_path && insideStorage(edit.thumbnail_path) && existsSync(edit.thumbnail_path),
    });
  }
  const timeline = buildTimeline({
    ...common,
    plan: edit.plan ?? EMPTY_PLAN,
    format: (edit.format ?? "long") as Format,
    plateAt: (edit.settings as { plate?: { from: number; to: number } | null } | null)?.plate ?? null,
    // Only what is already transcribed: rebuilding the timeline never waits for whisper.
    words: edit.recording.transcript ?? null,
  });
  const repeated = edit.brolls.filter((b) => b.path && !distinct.includes(b)).map((b) => b.slide);
  if (repeated.length)
    timeline.warnings.push(`Slide ${repeated.join(", ")} uses the same clip as an earlier slide, so it is left out: no clip is shown twice.`);
  return timeline;
}

/** Rebuilds and saves the timeline after the plan, cuts or b-roll changed. No-op until the recording is ready. */
export async function rebuildTimeline(id: string): Promise<Timeline | null> {
  const edit = await getEdit(id);
  if (!edit?.recording?.path || !edit.format) return null;
  const timeline = await defaultTimeline(edit);
  await updateEdit(id, { timeline });
  return timeline;
}

/**
 * BG cut's own pieces for the film (times are the film's, poster included): the poster clip, the doctor's mask for
 * each b-roll, the green name strip, a light flash at each jump cut and as each b-roll leaves, and its corner logo.
 */
async function bgcutPieces(o: {
  edit: Edit & { brolls: Broll[] };
  timeline: Timeline;
  rawPath: string;
  fps: string;
  settings: EditSettings;
  work: string;
  onProgress?: (fraction: number, message?: string) => void;
}) {
  const { edit, timeline: t, fps } = o;
  const cards = t.myth?.cards ?? [];
  const final = (x: number, side: "start" | "end" = "start") => toFinal(cards, x, side);
  const clips = edit.thumbnail_path && cards.length ? [await posterClip(edit.thumbnail_path, cards[0].length, fps)] : [];
  if (!matteAvailable() && t.brolls.length) throw new Error("The background-removal model is missing (tools/rvm). Install it to render BG cut.");
  const rate = rateValue(fps);
  const mattes: Record<number, string> = {};
  for (const [i, b] of t.brolls.entries()) {
    o.onProgress?.(0.03 + (0.02 * i) / t.brolls.length, `Cutting the doctor out of the background · b-roll ${i + 1} of ${t.brolls.length}`);
    // The kept parts under this b-roll, each read from its own start (as the film reads it) so frames line up.
    const pieces: { seg: Segment; skip: number; length: number }[] = [];
    let acc = 0;
    for (const seg of t.segments) {
      const d = seg.to - seg.from;
      const from = Math.max(b.start, acc), to = Math.min(b.end, acc + d);
      if (to - from > 0.01) pieces.push({ seg, skip: from - acc, length: to - from });
      acc += d;
    }
    if (!pieces.length) continue;
    const framing = framingChain(o.settings.framing, MATTE.w, MATTE.h);
    const input = pieces.flatMap((p) => ["-ss", p.seg.from.toFixed(3), "-t", (p.skip + p.length + 0.2).toFixed(3), "-an", "-i", o.rawPath]);
    const chain =
      pieces.map((p, k) => `[${k}:v]${framing},setsar=1,fps=${fps},trim=start=${p.skip.toFixed(3)}:duration=${p.length.toFixed(3)},setpts=PTS-STARTPTS[p${k}]`).join(";") +
      `;${pieces.map((_, k) => `[p${k}]`).join("")}concat=n=${pieces.length}:v=1:a=0,format=rgb24[m]`;
    const cuts: number[] = [];
    let f = 0;
    for (const p of pieces) {
      cuts.push(f);
      f += Math.round(p.length * rate);
    }
    mattes[b.slide] = await makeMatte({
      key: `${o.rawPath}|${JSON.stringify(pieces)}|${JSON.stringify(o.settings.framing)}`,
      input,
      chain,
      frames: Math.round((b.end - b.start) * rate),
      fps,
      cuts,
    });
  }
  const layers: Layer[] = [];
  if (t.strip) layers.push(await stripLayer({ speaker: edit.speaker, start: final(t.strip.start), end: final(t.strip.end, "end"), fps, dir: path.join(o.work, "strip") }));
  // Light flashes: at jump cuts in the doctor's speech and as each b-roll leaves (the sample's only transitions).
  // Only real jump cuts (1.5 s or more of the recording taken out), not the small tidy cuts of fillers and pauses.
  const jumps = jumpTimes(t.segments, t.brolls, t.duration).filter((j) => {
    let acc = 0;
    const k = t.segments.findIndex((s) => (acc += s.to - s.from) >= j - 0.001);
    return k >= 0 && k + 1 < t.segments.length && t.segments[k + 1].from - t.segments[k].to >= 1.5;
  });
  const flashes = [...jumps, ...t.brolls.map((b) => b.end).filter((e) => e < t.duration - 0.3)];
  layers.push(...(await leakLayers("short", fps, [...new Set(flashes.map((x) => final(x)))].sort((a, b) => a - b))));
  const logo = await bgcutLogo(edit.hospital!, path.join(o.work, "logo"));
  return { myth: clips.length ? { clips, voice: null } : undefined, bgcut: { mattes, logo }, layers };
}

/** Renders the film for an edit; returns the output path. */
export async function renderEdit(id: string, onProgress?: (fraction: number, message?: string) => void): Promise<string> {
  const edit = await getEdit(id);
  if (!edit) throw new Error("Edit not found.");
  const rec = edit.recording;
  if (!rec?.path) throw new Error("The raw recording is not available.");
  if (!edit.hospital) throw new Error("Choose the hospital first.");
  onProgress?.(0.01, "Analysing the recording");
  const analysis = await recordingAnalysis(rec);
  // Always recalculated from the planning document and the editor's changes, so a render never uses stale timing.
  const timeline = await defaultTimeline(edit);
  await updateEdit(id, { timeline });
  const info: Probe = await probe(rec.path);
  const fps = fpsOf(info);
  const work = path.join(await dir("tmp"), `render-${id}`);
  await rm(work, { recursive: true, force: true });

  onProgress?.(0.03, "Drawing the name plate");
  const layers = [];
  if (timeline.plate) {
    layers.push(await plateLayer({ speaker: edit.speaker, format: timeline.format, start: timeline.plate.start, end: timeline.plate.end, pace: timeline.plate.pace, fps, dir: path.join(work, "plate") }));
  }
  const settings = withDefaults(edit.settings as never);

  // Myth vs Fact: the intro, title and question cards, and a light flash from each question card into the doctor.
  let myth: { clips: string[]; voice: string | null } | undefined;
  let bgcut: Parameters<typeof renderFilm>[0]["bgcut"];
  if (edit.kind === "bg-cut") {
    onProgress?.(0.03, "Cutting the doctor out of the background");
    const r = await bgcutPieces({ edit, timeline, rawPath: rec.path, fps, settings, work, onProgress });
    myth = r.myth;
    bgcut = r.bgcut;
    layers.push(...r.layers);
  } else if (timeline.myth) {
    if (!timeline.myth.cards.some((c) => c.kind === "question")) throw new Error("No question card has an answer yet: set the answers in the Questions tab.");
    onProgress?.(0.03, "Drawing the Myth vs Fact cards");
    const m = mythSettings(edit);
    const photo = m.photo && insideStorage(m.photo) && existsSync(m.photo) ? m.photo : await photoFromRecording(rec.path, timeline.segments[0]?.from ?? 0, settings, path.join(work, "photo"));
    const clips = await mythCardClips({ cards: timeline.myth.cards, speaker: edit.speaker, photo, fps });
    myth = { clips, voice: m.voice && insideStorage(m.voice) && existsSync(m.voice) ? m.voice : null };
    const ends = cardTimes(timeline.myth.cards).filter((c) => c.card.kind === "question").map((c) => c.end);
    layers.push(...(await leakLayers("short", fps, ends)));
  }

  const brolls: FilmBroll[] = edit.brolls
    .filter((b) => b.path)
    .map((b) => ({ slide: b.slide, kind: b.kind, path: b.path!, duration: b.duration, width: b.width, height: b.height, frame: b.settings as FilmBroll["frame"] }));
  const out = await newPath("films", `${id}.mp4`);
  // Made once per recording and kept, so later renders start straight away.
  if (settings.sound.denoise) {
    onProgress?.(0.04, "Cleaning the voice");
    await cleanVoice(rec.path);
  }
  onProgress?.(0.05, "Rendering");
  await renderFilm({
    raw: rec.path, probe: info, analysis, timeline, hospital: edit.hospital, brolls,
    settings, workDir: work, out, extraLayers: layers, myth, bgcut,
    thumbnail: edit.thumbnail_path && insideStorage(edit.thumbnail_path) && existsSync(edit.thumbnail_path) ? edit.thumbnail_path : null,
    onProgress: (f) => onProgress?.(0.05 + f * 0.95, "Rendering"),
  });
  if (!process.env.KEEP_RENDER_WORK) await rm(work, { recursive: true, force: true });
  await stat(out);
  // Every film must be 1080 pixels or more on its short side and 30 fps or more; check the file itself.
  const made = await probe(out);
  const side = Math.min(made.width, made.height);
  if (side < FILM_MIN.side || made.fps < FILM_MIN.fps - 0.01)
    throw new Error(`The film came out at ${made.width}×${made.height}, ${Math.round(made.fps * 100) / 100} fps; it must be at least ${FILM_MIN.side}p and ${FILM_MIN.fps} fps.`);
  return out;
}

/** Approve: starts rendering in the background straight away. */
export async function startRender(id: string): Promise<{ done: Promise<void> }> {
  const edit = await getEdit(id);
  if (!edit) throw new Error("Edit not found.");
  if (edit.status === "rendering") throw new Error("Already rendering.");
  await updateEdit(id, { status: "rendering", progress: 0, message: "Starting" });
  const job = await createJob("render", {}, id);
  let writes = Promise.resolve();
  let last = 0;
  const done = runJob(job, async (report) => {
    try {
      const out = await renderEdit(id, (p, m) => {
        report(p, m);
        if (Date.now() - last < 500) return;
        last = Date.now();
        writes = writes.then(() => updateEdit(id, { progress: p, message: m ?? null })).catch(() => {});
      });
      await writes;
      const old = edit.film_path;
      await updateEdit(id, { status: "done", progress: 1, message: null, film_path: out, film_downloaded_at: null });
      if (old && old !== out) await rm(old, { force: true });
      return { film: out };
    } catch (err) {
      await writes;
      await updateEdit(id, { status: "failed", message: (err as Error).message.slice(0, 500) });
      throw err;
    }
  });
  return { done };
}
