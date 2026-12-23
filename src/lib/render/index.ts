import { existsSync } from "node:fs";
import { isDefaultFrame, thumbnailFilter, thumbnailFrameOf, type ThumbnailFrame } from "./thumbnail-frame";
import type { Framing } from "./settings";
import { framingForFace, recordingFace } from "./bgcut-framing";
import { doctorStoryPart, partCardClip, storyLongTimeline } from "./doctor-story";
import { captionWordsOf } from "@/lib/transcript-edit";
import { british, britishWords } from "@/lib/british";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, json } from "@/lib/db";
import { getEdit, updateEdit, type Broll, type Edit, type Recording } from "@/lib/edits";
import { createJob, runJob } from "@/lib/jobs";
import { analyseAudio, silences, type AudioAnalysis } from "@/lib/media/audio";
import { probe, type Probe } from "@/lib/media/probe";
import { fillWordGaps, hinglishSpans, transcribe, translateStretches, whisperAvailable, withTranslatedPieces, wordGaps, type Language, type Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { missingClips, withoutMissingClips } from "@/lib/plan/clips";
import { withTitles } from "@/lib/plan/centre";
import { hasShortText, isAskExpert, isDoctorTells, isGuard, isPatientSpeaks } from "@/lib/edit-kinds";
import { askSettings, QUESTION, questionSpan } from "./ask-expert";
import { manifest } from "@/lib/brand/assets";
import { hospitalName } from "@/lib/brand/hospitals";
import { guardTimeline, type GuardSettings } from "./guard";
import { dir, insideStorage, newPath } from "@/lib/storage";
import { cleanVoice } from "@/lib/media/voice";
import { ffmpeg, ffmpegOutput } from "@/lib/media/ffmpeg";
import { fpsOf, renderFilm, type FilmBroll } from "./film";
import { leakLayers } from "./leak";
import { bgcutTimeline } from "./bgcut-timeline";
import { jumpTimes } from "./transitions";
import { matteAvailable, MATTE, type Matte } from "@/lib/media/matte";
import { matteFromPieces, piecesFor, warmPieces, whileRendering, type MatteSource } from "@/lib/media/matte-pieces";
import { alignAvailable, alignWords } from "@/lib/media/align";
import { transcribeNative } from "@/lib/media/native";
import { languageName, spokenLanguageOf, type NativeLanguage } from "@/lib/subtitle-language";
import { findOtherSpeakers, SPEAKERS_VERSION, speakerAvailable, type OtherVoice } from "@/lib/media/speaker";
import type { Layer } from "./film";
import { cardTimes, matchVoice, splitVoice, toFinal, type MythSettings } from "./myth";
import { mythCardClips, posterClip } from "./myth-cards";
import { mythTimeline, spliceTimeline } from "./myth-timeline";
import { BGCUT } from "./bgcut";
import { gridTimeline, planPieces } from "./pieces";
import { TESTIMONIAL, TESTIMONIAL_LONG, patientCardLines, patientCardRaster, patientSettings, testimonialEndCard, testimonialTimeline } from "./testimonial";
import { blurFacesInFile, detectFaces, FACE, faceAvailable, makeFaceMask } from "@/lib/media/face";
import { plateLayer } from "./plate";
import { FILM_MIN, framingChain, lutyuv, rateValue, withDefaults, type EditSettings } from "./settings";
import { settleThanks } from "./thanks";
import { buildTimeline, toOutput, toRaw, type Format, type Segment, type Timeline } from "./timeline";

/** The intro circle's picture: this many pixels square (it is zoomed to 1270 in the film). */
const CIRCLE = 1000;
/** Seconds of the intro the circle is on screen (myth-cards.ts PHOTO_PATH). */
const CIRCLE_TIME = 3.2;

/**
 * The doctor for the intro circle, from the recording (2026-12-15, as the sample: the doctor talking, without sound):
 * a square around the face from the first stretch of an answer long enough, in the film's framing and colours. One
 * picture a film frame, or (`still`) only the first. The face is found by the face detector; without one, the square is
 * where the head usually is in a Shorts frame.
 */
async function circleFromRecording(raw: string, segments: Segment[], settings: EditSettings, fps: string, dir: string, still: boolean): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const long = segments.find((s) => s.to - s.from >= CIRCLE_TIME + 0.4) ?? [...segments].sort((a, b) => b.to - b.from - (a.to - a.from))[0] ?? { from: 0, to: 0 };
  const at = long.from + (long.to - long.from >= CIRCLE_TIME + 0.4 ? 0.2 : 0);
  // Twice the film's size, so a 4K recording stays sharp when the circle is zoomed.
  const W = 2160, H = 3840;
  const framed = framingChain(settings.framing, W, H);
  let box = { x: W * 0.139, y: H * 0.24, side: W * 0.556 };
  if (faceAvailable()) {
    const rgb = await ffmpegOutput(["-ss", (at + 1).toFixed(3), "-i", raw, "-frames:v", "1", "-vf", `${framed},scale=${FACE.inW}:${FACE.inH}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).catch(() => null);
    const face = rgb && rgb.length >= FACE.inW * FACE.inH * 3 ? (await detectFaces(rgb))[0] : undefined;
    if (face) {
      // As in the sample: forehead to chin a little under half the circle, a quarter of it above.
      const side = Math.min(W, 2.3 * (face.y2 - face.y1) * H);
      const x = ((face.x1 + face.x2) / 2) * W - side / 2;
      const y = face.y1 * H - 0.25 * side;
      box = { side, x: Math.max(0, Math.min(W - side, x)), y: Math.max(0, Math.min(H - side, y)) };
    }
  }
  const even = (v: number) => Math.round(v / 2) * 2;
  const grade = lutyuv(settings.colour);
  const chain = [framed, `crop=${even(box.side)}:${even(box.side)}:${even(box.x)}:${even(box.y)}`, `scale=${CIRCLE}:${CIRCLE}`, "format=yuv420p", ...(grade ? [grade] : []), `fps=${fps}`];
  const count = still ? 1 : Math.ceil(CIRCLE_TIME * rateValue(fps)) + 1;
  await ffmpeg(["-ss", at.toFixed(3), "-i", raw, "-frames:v", String(count), "-vf", chain.join(","), "-q:v", "2", path.join(dir, "doctor-%04d.jpg")]);
  const files = (await readdir(dir)).filter((f) => /^doctor-\d+\.jpg$/.test(f)).sort();
  if (!files.length) throw new Error("No picture of the doctor could be taken from the recording for the intro.");
  return files.map((f) => path.join(dir, f));
}

type StoredAnalysis = Omit<AudioAnalysis, "levels" | "others"> & { others?: AudioAnalysis["others"]; speakers?: OtherVoice[] | null; speakersVersion?: number };

/** Audio analysis of a recording, computed once and kept with it. */
export async function recordingAnalysis(rec: Recording): Promise<StoredAnalysis> {
  const [row] = await (await db()).query<{ analysis: StoredAnalysis | null }>("select analysis from recordings where id = $1", [rec.id]);
  // Measured before other voices were looked for: those are found now, once, the rest kept as it was.
  if (row?.analysis && (row.analysis.others || !rec.path)) return row.analysis;
  if (row?.analysis) {
    const others = (await analyseAudio(rec.path!).catch(() => null))?.others;
    if (!others) return row.analysis;
    await (await db()).query("update recordings set analysis = analysis || $2::text::jsonb where id = $1", [rec.id, json({ others })]);
    return { ...row.analysis, others };
  }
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
export async function recordingTranscript(...args: Parameters<typeof heardTranscript>): Promise<Word[] | null> {
  // In British spelling, as all Fortis content (whisper spells the American way).
  const words = await heardTranscript(...args);
  return words && britishWords(words);
}

async function heardTranscript(rec: Recording, onProgress?: (fraction: number) => void, again = false, language: Language | null = null): Promise<Word[] | null> {
  const [row] = await (await db()).query<{ transcript: Word[] | null }>("select transcript from recordings where id = $1", [rec.id]);
  const store = async (words: Word[]) => (await db()).query("update recordings set transcript = $2::text::jsonb where id = $1", [rec.id, json(words)]);
  if (row?.transcript && !(again && rec.path)) {
    let words = row.transcript;
    // Transcribed before Hindi sentences in English letters were translated (2026-12-18): translated now, once.
    const done = (rec.analysis as { hinglishDone?: boolean } | null)?.hinglishDone;
    if (!done && rec.path && whisperAvailable() && !spokenLanguageOf(words) && !words.some((w) => w.lang)) {
      const spans = hinglishSpans(words);
      if (spans.length) {
        const translated = await translateStretches(rec.path, spans, path.join(await dir("tmp"), `hinglish-${rec.id}`)).catch((err) => (console.error(`Translating Hinglish failed for recording ${rec.id}:`, err), null));
        if (translated) {
          words = withTranslatedPieces(words, spans, translated);
          await store(words);
        }
      }
      await (await db()).query(`update recordings set analysis = coalesce(analysis, '{}'::jsonb) || '{"hinglishDone": true}'::jsonb where id = $1`, [rec.id]);
    }
    if (spokenLanguageOf(words) || words.some((w) => w.lang)) return words;
    // Transcribed before skipped stretches were caught (2026-12-14): stretches with speech in them (by the recording's
    // pauses) and no words are transcribed on their own, once.
    const analysis = rec.analysis as (AudioAnalysis & { transcriptGapsFilled?: boolean }) | null;
    if (rec.path && whisperAvailable() && analysis?.pauses && !analysis.transcriptGapsFilled) {
      const duration = rec.duration ?? 0;
      const spoken = (g: { from: number; to: number }) =>
        g.to - g.from - analysis.pauses.reduce((sum, p) => sum + Math.max(0, Math.min(p.end, g.to) - Math.max(p.start, g.from)), 0);
      const gaps = wordGaps(words, duration).filter((g) => spoken(g) >= 2);
      if (gaps.length) {
        const filled = await fillWordGaps(rec.path, words, duration, path.join(await dir("tmp"), `whisper-gaps-${rec.id}`), gaps).catch((err) => (console.error(`Filling transcript gaps failed for recording ${rec.id}:`, err), words));
        if (filled.length > words.length) {
          const added = filled.filter((w) => !words.includes(w));
          const aligned = alignAvailable() ? await alignWords(rec.path, added).catch(() => added) : added;
          words = [...words, ...aligned].sort((a, b) => a.start - b.start);
          await store(words);
        }
      }
      await (await db()).query(`update recordings set analysis = analysis || '{"transcriptGapsFilled": true}'::jsonb where id = $1`, [rec.id]);
    }
    // Transcribed before word starts were lined up with the sound: lined up now, once, and kept.
    if (!rec.path || !alignAvailable() || !words.length || words.some((w) => w.aligned)) return words;
    const aligned = await alignWords(rec.path, words).catch((err) => (console.error(`Word alignment failed for recording ${rec.id}:`, err), null));
    if (!aligned) return words;
    await store(aligned);
    return aligned;
  }
  if (!rec.path || !whisperAvailable()) return null;
  try {
    const heard = await transcribe(rec.path, path.join(await dir("tmp"), `whisper-${rec.id}`), onProgress, language);
    // Exact word starts (captions in time with the voice); whisper's own times if the aligner is missing or fails.
    const words = await alignWords(rec.path, heard).catch((err) => (console.error(`Word alignment failed for recording ${rec.id}:`, err), heard));
    await store(words);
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
  // Question cards in British spelling, as all Fortis content.
  const questions = Array.isArray(m?.questions) ? m.questions.map((q) => (q && typeof q.text === "string" ? { ...q, text: british(q.text) } : q)) : [];
  return { questions, voice: m?.voice ?? null, photo: m?.photo ?? null };
}

/** The question voice's transcript, if it was made for this very file (kept beside it, redone if the file changes). */
async function keptVoiceTranscript(voice: string): Promise<Word[] | null> {
  const { size, mtimeMs } = await stat(voice);
  try {
    const k = JSON.parse(await readFile(`${voice}.words.json`, "utf8")) as { size: number; mtimeMs: number; words: Word[] };
    if (k.size === size && k.mtimeMs === mtimeMs && Array.isArray(k.words)) return k.words;
  } catch {
    // Not transcribed yet.
  }
  return null;
}

/** Voice files being transcribed now, so a file is never transcribed twice at once. */
const voiceJobs = new Map<string, Promise<Word[] | null>>();

/**
 * What is said in the question voice file, transcribed on this machine (whisper.cpp, then the word aligner) and kept
 * beside the file. Null when whisper.cpp is missing or fails.
 */
export function transcribeVoice(voice: string): Promise<Word[] | null> {
  const running = voiceJobs.get(voice);
  if (running) return running;
  const job = (async () => {
    const kept = await keptVoiceTranscript(voice);
    if (kept || !whisperAvailable()) return kept;
    const { size, mtimeMs } = await stat(voice);
    const heard = await transcribe(voice, path.join(await dir("tmp"), `whisper-voice-${path.basename(voice)}`));
    const words = alignAvailable() ? await alignWords(voice, heard).catch(() => heard) : heard;
    await writeFile(`${voice}.words.json`, JSON.stringify({ size, mtimeMs, words }));
    return words;
  })()
    .catch((err) => (console.error(`Transcribing the question voice ${voice} failed:`, err), null))
    .finally(() => voiceJobs.delete(voice));
  voiceJobs.set(voice, job);
  return job;
}

/** Myth vs Fact: transcribes the edit's question voice (if any) and waits; for background jobs. */
export async function transcribeMythVoice(edit: Pick<Edit, "settings">): Promise<void> {
  const voice = mythSettings(edit).voice;
  if (voice && insideStorage(voice) && existsSync(voice)) await transcribeVoice(voice);
}

/**
 * Each question's piece of the question voice; null without a voice file (or one that is missing). Found by what is
 * said (matchVoice), so the myths may be read in any order and extra words are skipped. Not transcribed yet (a voice
 * just added in the Questions tab): cut at its longest pauses, in order, for now, while it is transcribed in the
 * background; the edit's timeline is then built again with the matched pieces.
 */
async function voicePieces(voice: string | null | undefined, questions: string[], editId: string) {
  if (!voice || !insideStorage(voice) || !existsSync(voice)) return null;
  const duration = (await probe(voice)).duration;
  const words = await keptVoiceTranscript(voice);
  if (words?.length) return matchVoice(words, questions, duration);
  if (whisperAvailable() && !voiceJobs.has(voice))
    void transcribeVoice(voice).then((w) => (w?.length ? rebuildTimeline(editId) : null)).catch(() => {});
  const gaps = (await silences(voice)).map((p) => ({ start: p.start, end: Math.min(p.end, duration) }));
  return splitVoice(gaps, duration, questions.length) ?? questions.map(() => null);
}

/**
 * Where the video starts and ends in the recording (seconds), set on New edit or in the Film tab: a number replaces the
 * planning document's marker, null clears it (automatic: from the first word to the last); left out, the planning
 * document's (if any) applies.
 */
/** `startWord` / `endWord`: the words typed to choose it, when it was not typed as a time. */
export type RecordingRange = { start?: number | null; end?: number | null; startWord?: string; endWord?: string };

/** The plan with the edit's own start and end (settings.range) over the planning document's. */
export function planned(edit: Pick<Edit, "plan" | "settings">): Plan {
  const plan = withTitles(withoutMissingClips(edit.plan ?? EMPTY_PLAN));
  const range = (edit.settings as { range?: RecordingRange } | null)?.range;
  if (!range) return plan;
  const marker = (v: unknown, was: Plan["start"]) => (v === null ? null : typeof v === "number" && Number.isFinite(v) && v >= 0 ? { time: v, cue: null } : was);
  const start = marker(range.start, plan.start);
  return { ...plan, start: start && typeof range.start === "number" && range.startWord ? { ...start, exact: true } : start, end: marker(range.end, plan.end) };
}

/**
 * The recording's words in Hindi or Marathi as spoken, written once and kept with it (analysis.native), shown beside the
 * English translation in the Cuts tab. The subtitles are always the English (2026-12-18, the user's rule).
 */
export function nativeTranscript(rec: Recording, language: NativeLanguage): Promise<Word[]> {
  const kept = rec.analysis?.native?.[language];
  if (kept?.length) return Promise.resolve(kept);
  // It takes minutes, and the Cuts tab, the subtitles and the preparation may all ask: one job for all of them.
  const jobs = ((globalThis as { nativeJobs?: Map<string, Promise<Word[]>> }).nativeJobs ??= new Map());
  const key = `${rec.id}:${language}`;
  const job = jobs.get(key) ?? writeNative(rec, language).finally(() => jobs.delete(key));
  jobs.set(key, job);
  return job;
}

async function writeNative(rec: Recording, language: NativeLanguage): Promise<Word[]> {
  if (!rec.path) throw new Error("The raw recording has been deleted, so it can’t be transcribed.");
  await recordingAnalysis(rec);
  const words = await transcribeNative(rec.path, path.join(await dir("tmp"), `native-${rec.id}`), language);
  if (!words.length) throw new Error(`No ${languageName(language)} was heard in the recording.`);
  await (await db()).query(
    "update recordings set analysis = jsonb_set(analysis, '{native}', coalesce(analysis->'native', '{}'::jsonb) || $2::text::jsonb) where id = $1",
    [rec.id, json({ [language]: words })],
  );
  return words;
}

/** Builds the default timeline from the plan, the pauses and the b-roll that is present. */
export async function defaultTimeline(edit: Edit & { brolls: Broll[]; recording: Recording | null }): Promise<Timeline> {
  const t = await kindTimeline(edit);
  const missing = missingClips(edit.plan);
  if (!missing.length) return t;
  const warning = `The planning document has times in ${missing.join(" and ")}, which ${missing.length > 1 ? "are" : "is"} not among the recording's files, so those rows are not used. Add the file to the recording, named as in the document.`;
  return { ...t, warnings: [warning, ...t.warnings] };
}

/**
 * Myth vs Fact: where anyone but the doctor is heard, told by the voice (media/speaker.ts), worked out once per
 * recording and kept with it. Without the model, or when no voice stands out, those told by loudness.
 */
export async function speakersOf(rec: Recording, analysis: StoredAnalysis): Promise<OtherVoice[]> {
  const current = analysis.speakersVersion === SPEAKERS_VERSION;
  if (!current && rec.path && speakerAvailable()) {
    const { levels, pauses } = await analyseAudio(rec.path);
    const speakers = await findOtherSpeakers(rec.path, pauses, levels).catch((err) => (console.error(`Telling the voices of recording ${rec.id} apart failed:`, err), undefined));
    if (speakers !== undefined) await (await db()).query("update recordings set analysis = analysis || $2::text::jsonb where id = $1", [rec.id, json({ speakers, speakersVersion: SPEAKERS_VERSION })]);
    if (speakers !== undefined) return speakers ?? analysis.others ?? [];
  }
  return analysis.speakers ?? analysis.others ?? [];
}

async function kindTimeline(stored: Edit & { brolls: Broll[]; recording: Recording | null }): Promise<Timeline> {
  if (!stored.recording) throw new Error("The recording is not ready.");
  if (isGuard(stored.kind)) {
    const rec = stored.recording;
    const parts = rec.parts?.length ? rec.parts : [{ path: rec.path ?? "recording", name: rec.original_name, duration: rec.duration ?? 0 }];
    const t = guardTimeline({
      parts: parts.map((p) => ({ key: path.basename(p.path), name: p.name, duration: p.duration })),
      duration: rec.duration ?? 0,
      hospital: stored.hospital ? hospitalName(stored.hospital) : null,
      settings: (stored.settings as { guard?: GuardSettings } | null)?.guard,
    });
    if (!(await manifest().catch(() => null))?.guardMusic && !withDefaults(stored.settings as never).sound.music)
      t.warnings.push("There is no Guard of Honour music yet, so the film is silent. Add a track on the Brand page.");
    return t;
  }
  const analysis = await recordingAnalysis(stored.recording);
  // A thank-you before a silence is given its real time, for the subtitles and the film's end alike.
  const said = <T extends Word[] | null | undefined>(w: T): T => (w ? (settleThanks(w, analysis.pauses) as T) : w);
  const edit = { ...stored, recording: { ...stored.recording, transcript: said(stored.recording.transcript) } };
  // The subtitles' words when they are not simply the transcript: corrected by hand.
  const ownCaptionWords = (e: typeof edit) => said(captionWordsOf(e.settings, null));
  const distinct = distinctBrolls(edit.brolls);
  const common = {
    pauses: analysis.pauses,
    others: analysis.others ?? [],
    duration: edit.recording.duration ?? 0,
    spoken: said(edit.recording.analysis?.native?.hi ?? edit.recording.analysis?.native?.mr ?? null),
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
    extraFillers: (edit.settings as { extraFillers?: boolean } | null)?.extraFillers === true,
    tightPauses: (edit.settings as { tightPauses?: boolean } | null)?.tightPauses === true,
  };
  if (edit.kind === "myth-fact") {
    const myth = mythSettings(edit);
    return mythTimeline({
      ...common,
      others: await speakersOf(edit.recording, analysis),
      myth,
      plan: planned(edit),
      words: edit.recording.transcript ?? null,
      captionWords: ownCaptionWords(edit),
      subtitles: (edit.settings as { subtitles?: boolean } | null)?.subtitles !== false,
      voice: await voicePieces(myth.voice, myth.questions.filter((q) => q.text.trim()).map((q) => q.text), edit.id),
    });
  }
  if (edit.kind === "testimonial" || edit.kind === "testimonial-long") {
    const long = edit.kind === "testimonial-long";
    const patient = patientSettings(edit.settings);
    const named = long && patient.show;
    // The name can be taken out of English only: a patient kept private never gets subtitles in another script.
    const readable = (w: Word[] | null | undefined) => (w && (named || !w.some((x) => x.lang)) ? w : null);
    const t = testimonialTimeline({
      ...common,
      plan: planned(edit),
      words: edit.recording.transcript ?? null,
      captionWords: readable(ownCaptionWords(edit)) ?? readable(edit.recording.transcript) ?? [],
      // The patient's name: never shown (long: unless they agreed), and taken out of the subtitles.
      name: edit.speaker.name,
      format: long ? "long" : "short",
      show: long && patient.show,
      card: long && (({ name, lines }) => !!name || lines.length > 0)(patientCardLines(edit.speaker.name, patient)),
    });
    // Switched back to private after Marathi was chosen: their name cannot be found in it, in the sound either.
    if (!named && edit.recording.transcript?.some((w) => w.lang))
      t.warnings.unshift("This patient is private but the transcript is in Marathi, so their name cannot be found and cut. Choose “Transcribe again” in the Cuts tab, and listen for the name.");
    return t;
  }
  if (edit.kind === "testimonial-doctor-long") {
    return storyLongTimeline({
      ...common,
      plan: planned(edit),
      format: "long",
      plateAt: (edit.settings as { plate?: { from: number; to: number } | null } | null)?.plate ?? null,
      words: edit.recording.transcript ?? null,
      captionWords: ownCaptionWords(edit),
    });
  }
  if (edit.kind === "bg-cut") {
    // Its captions come in word by word as the doctor speaks: a transcript made before word starts were lined up with
    // the sound is lined up now (once, then kept).
    const stored = edit.recording.transcript;
    const words = stored?.length && !stored.some((w) => w.aligned || w.translated || w.lang) ? await recordingTranscript(edit.recording) : stored;
    return bgcutTimeline({
      ...common,
      plan: planned(edit),
      words: words ?? null,
      // Captions corrected by hand in the Film tab, if any (tidying still goes by what was said).
      captionWords: ownCaptionWords(edit),
      plateAt: (edit.settings as { plate?: { from: number; to: number } | null } | null)?.plate ?? null,
      zooms: (edit.settings as { zooms?: boolean } | null)?.zooms !== false,
      poster: !!edit.thumbnail_path && insideStorage(edit.thumbnail_path) && existsSync(edit.thumbnail_path),
    });
  }
  // Ask the Expert: the question's shot, as long as its voice needs (ask-expert.ts).
  const plan = planned(edit);
  const ask = isAskExpert(edit.kind) ? askSettings(edit.settings) : null;
  const span = ask ? questionSpan(plan, ask.speech, common.duration || Infinity) : null;
  const timeline = buildTimeline({
    ...common,
    plan,
    question: span ? { span, voice: ask!.speech } : null,
    format: (edit.format ?? "long") as Format,
    plateAt: (edit.settings as { plate?: { from: number; to: number } | null } | null)?.plate ?? null,
    // Only what is already transcribed: rebuilding the timeline never waits for whisper.
    words: edit.recording.transcript ?? null,
    // Normal Shorts (older edits without a type too) and the testimonial told by the doctor: each text stays with one shot.
    textInShot: hasShortText(edit.kind),
  });
  if (edit.format === "short" && hasShortText(edit.kind) && (edit.settings as { textColours?: string } | null)?.textColours === "keywords") timeline.textColours = "keywords";
  if (span && ask?.speech && span.to - span.from < ask.speech.to - ask.speech.from + QUESTION.lead)
    timeline.warnings.unshift(`The question voice is longer than the recording before the answer, so its end is cut. Give the question row an earlier start.`);
  if (ask && !ask.speech) timeline.warnings.unshift("No question voice yet: add it in the Sound tab. Until then the recording is heard under the question.");
  if (ask && !plan.blocks.some((b) => b.voiceover) && plan.blocks.length) timeline.warnings.push("No row says “Voiceover to be used”, so the first row is taken as the question.");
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
  if (edit.kind === "bg-cut") warmCutout(id);
  return timeline;
}

/** Where BG cut's cut-out is read from: the recording framed as in the film. */
function bgcutSource(raw: string, settings: EditSettings, fps: string): MatteSource {
  return { raw, framing: framingChain(settings.framing, MATTE.w, MATTE.h), fps, rows: BGCUT.broll.bottom + 8 };
}

/** Seconds a BG cut edit waits after a change before its cut-out is started, so a run of changes starts it once. */
const WARM_DELAY = 4000;
const warmTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * BG cut (2026-12-18, the user's request): the doctor is cut out in the background as soon as the edit is ready, and
 * again after a change, so Render finds it done. All the kept speech is cut out, b-roll first, so moving a b-roll later
 * needs nothing new. Pieces done before are kept (matte-pieces.ts). Never throws.
 */
export function warmCutout(id: string): void {
  clearTimeout(warmTimers.get(id));
  warmTimers.set(
    id,
    setTimeout(() => {
      warmTimers.delete(id);
      void (async () => {
        const edit = await getEdit(id);
        const rec = edit?.recording;
        const t = edit?.timeline as Timeline | null | undefined;
        if (edit?.kind !== "bg-cut" || !rec?.path || !t?.segments?.length || !matteAvailable()) return;
        const fps = fpsOf(await probe(rec.path));
        const settings = withDefaults(edit.settings as never);
        const under = t.brolls.map((b) => ({ from: toRaw(t.segments, b.start), to: toRaw(t.segments, b.end) }));
        const first = piecesFor(under, fps, rec.duration ?? Infinity);
        const all = piecesFor(t.segments, fps, rec.duration ?? Infinity);
        await warmPieces(bgcutSource(rec.path, settings, fps), [...first, ...all.filter((c) => !first.includes(c))], id);
      })().catch(() => {});
    }, WARM_DELAY),
  );
}

/**
 * BG cut's own pieces for the film (times are the film's, poster included): the poster clip, the doctor's mask for
 * each b-roll, a light flash at each jump cut and as each b-roll leaves.
 */
async function bgcutPieces(o: {
  edit: Edit & { brolls: Broll[] };
  timeline: Timeline;
  rawPath: string;
  fps: string;
  settings: EditSettings;
  work: string;
  onProgress?: (fraction: number, message?: string) => void;
  /** A preview: only the b-roll in these seconds of the film (its own time) is cut out. */
  window?: { start: number; end: number };
}) {
  const { edit, timeline: t, fps } = o;
  const cards = t.myth?.cards ?? [];
  const final = (x: number, side: "start" | "end" = "start") => toFinal(cards, x, side);
  const clips = edit.thumbnail_path && cards.length ? [await posterClip(edit.thumbnail_path, cards[0].length, fps, thumbnailFrameOf(edit.settings))] : [];
  if (!matteAvailable() && t.brolls.length) throw new Error("The background-removal model is missing (tools/rvm). Install it to render BG cut.");
  const rate = rateValue(fps);
  const mattes: Record<number, Matte> = {};
  // On the film's own frames (pieces.ts): worked out from the times alone, mask and picture could be a frame apart, and a
  // moving head then had a line of the room down one side.
  const cardsAt = cardTimes(cards);
  const spliced = cards.length ? spliceTimeline(t) : t;
  const filmPieces = planPieces(spliced.segments, cardsAt, rate);
  const onGrid = gridTimeline(spliced, filmPieces, rate);
  for (const [i, b] of onGrid.brolls.entries()) {
    if (o.window && (b.end <= o.window.start || b.start >= o.window.end)) continue;
    o.onProgress?.(0.03 + (0.02 * i) / t.brolls.length, `Cutting the doctor out of the background · b-roll ${i + 1} of ${t.brolls.length}`);
    // The kept parts under this b-roll, each read as the film reads it: from the same moment, the same number of frames.
    const f0 = Math.round(b.start * rate), f1 = Math.round(b.end * rate);
    const parts = filmPieces.flatMap((p) => {
      const from = Math.max(f0, p.g), to = Math.min(f1, p.g + p.n);
      return p.kind === "seg" && to > from ? [{ at: p.seg.from + (from - p.g) / rate, frames: to - from }] : [];
    });
    if (!parts.length) continue;
    // From the cut-out kept in pieces of the recording (matte-pieces.ts): pieces worked out before, in the background or
    // for an earlier render, are reused.
    mattes[b.slide] = await matteFromPieces(bgcutSource(o.rawPath, o.settings, fps), parts);
  }
  const layers: Layer[] = [];
  // Light flashes: at jump cuts in the doctor's speech and as each b-roll leaves (the sample's only transitions).
  // Only real jump cuts (1.5 s or more of the recording taken out), not the small tidy cuts of fillers and pauses.
  const jumps = jumpTimes(t.segments, t.brolls, t.duration).filter((j) => {
    let acc = 0;
    const k = t.segments.findIndex((s) => (acc += s.to - s.from) >= j - 0.001);
    return k >= 0 && k + 1 < t.segments.length && t.segments[k + 1].from - t.segments[k].to >= 1.5;
  });
  const flashes = [...jumps, ...t.brolls.map((b) => b.end).filter((e) => e < t.duration - 0.3)];
  // …and into each zoom on the doctor, unless one is already there.
  for (const z of t.zooms ?? []) if (!z.push && !flashes.some((x) => Math.abs(x - z.start) < 0.6)) flashes.push(z.start);
  layers.push(...(await leakLayers("short", fps, [...new Set(flashes.map((x) => final(x)))].sort((a, b) => a - b), "bgcut")));
  return { myth: clips.length ? { clips, voice: null } : undefined, bgcut: { mattes }, layers };
}

/**
 * Patient testimonial's own pieces: the mask of the patient's face over the whole speech (read once from the
 * recording, framed as in the film, the kept parts cut out by time), b-roll copies with faces blurred
 * and its end card.
 */
async function testimonialPieces(o: {
  edit: Edit & { brolls: Broll[] };
  timeline: Timeline;
  rawPath: string;
  fps: string;
  settings: EditSettings;
  work: string;
  brolls: FilmBroll[];
  onProgress?: (fraction: number, message?: string) => void;
}) {
  const { edit, timeline: t, fps } = o;
  // Long, the patient agreed to be seen: nothing is blurred.
  if (edit.kind === "testimonial-long" && patientSettings(edit.settings).show) {
    const endCard = await testimonialEndCard(edit.hospital!, t.format);
    return { brolls: o.brolls, testimonial: { faceMask: null, endCard, endCardLength: TESTIMONIAL_LONG.endCard } };
  }
  if (!faceAvailable()) throw new Error("The face-blurring model is missing (tools/face). Install it to render a patient testimonial.");
  o.onProgress?.(0.03, "Finding the patient's face to blur it");
  const rate = rateValue(fps);
  const n = t.segments.length;
  // Framed as the film is (portrait Short, landscape long), at a small size, before the detector's squeeze.
  const framing = t.format === "long" ? framingChain(o.settings.framing, 1280, 720) : framingChain(o.settings.framing, 720, 1280);
  const chain =
    `[0:v]${framing},setsar=1,fps=${fps},split=${n}${t.segments.map((_, k) => `[s${k}]`).join("")};` +
    t.segments.map((s, k) => `[s${k}]trim=start=${s.from.toFixed(3)}:end=${s.to.toFixed(3)},setpts=PTS-STARTPTS[p${k}]`).join(";") +
    `;${t.segments.map((_, k) => `[p${k}]`).join("")}concat=n=${n}:v=1:a=0,scale=${FACE.inW}:${FACE.inH},format=rgb24[m]`;
  const cuts: number[] = [];
  let frame = 0;
  for (const s of t.segments) {
    cuts.push(frame);
    frame += Math.round((s.to - s.from) * rate);
  }
  const faceMask = await makeFaceMask({
    owner: o.rawPath,
    key: `${o.rawPath}|${JSON.stringify(t.segments)}|${JSON.stringify(o.settings.framing)}${t.format === "long" ? "|long" : ""}`,
    input: ["-t", (t.segments.at(-1)!.to + 0.5).toFixed(3), "-an", "-i", o.rawPath],
    chain,
    frames: Math.round(t.duration * rate),
    fps,
    cuts,
  });
  // Before/after photos and clips of the patient: their faces blurred too.
  o.onProgress?.(0.045, "Blurring faces in the b-roll");
  const brolls: FilmBroll[] = [];
  for (const b of o.brolls) brolls.push({ ...b, path: await blurFacesInFile(b.path, b.kind, fps) });
  const endCard = await testimonialEndCard(edit.hospital!, t.format);
  return { brolls, testimonial: { faceMask, endCard, endCardLength: t.format === "short" ? TESTIMONIAL.endCard : TESTIMONIAL_LONG.endCard } };
}

/**
 * BG cut: the doctor framed as in its sample (bgcut-framing.ts), worked out from their face once and saved as the
 * edit's framing, so the Framing tab shows it and can change it. Framing already set (by hand or before) is kept.
 */
export async function ensureBgcutFraming(id: string): Promise<void> {
  const edit = await getEdit(id);
  const rec = edit?.recording;
  if (edit?.kind !== "bg-cut" || !rec?.path || !rec.width || !rec.height) return;
  const settings = (edit.settings ?? {}) as { framing?: Partial<Framing>; framedFromFace?: boolean };
  // Done once; framing moved off the default (no zoom, centred) by hand is never replaced.
  if (settings.framedFromFace) return;
  const f = settings.framing;
  const untouched = !f || ((f.zoom ?? 1) === 1 && (f.x ?? 0.5) === 0.5 && (f.y ?? 0.5) === 0.5);
  const face = untouched ? await recordingFace(rec.path, rec.duration ?? 0).catch(() => null) : null;
  await updateEdit(id, { settings: { ...edit.settings, framedFromFace: true, ...(face ? { framing: framingForFace(face, rec.width / rec.height) } : {}) } });
}

/** Where an edit's film pieces are kept between renders (render/pieces.ts). */
export async function pieceFolder(id: string): Promise<string> {
  return path.join(await dir("tmp"), "render-pieces", id);
}

/** Renders the film for an edit; returns the output path. */
export async function renderEdit(id: string, onProgress?: (fraction: number, message?: string) => void, preview?: PreviewAt): Promise<string> {
  await ensureBgcutFraming(id);
  const edit = await getEdit(id);
  if (!edit) throw new Error("Edit not found.");
  const rec = edit.recording;
  if (!rec?.path) throw new Error("The raw recording is not available.");
  if (!edit.hospital) throw new Error("Choose the hospital first.");
  onProgress?.(0.01, "Analysing the recording");
  // Guard of Honour: nobody speaks, so the sound is not looked at.
  const guard = isGuard(edit.kind);
  const analysis = guard ? { floor: -60, loudness: -70 } : await recordingAnalysis(rec);
  // The transcript checked first: a stretch whisper skipped is transcribed now, once (recordingTranscript), so the text
  // is timed to every word.
  if (!guard && rec.transcript?.length) {
    onProgress?.(0.02, "Checking the transcript");
    await recordingTranscript(rec);
  }
  const fresh = (await getEdit(id)) ?? edit;
  // Always recalculated from the planning document and the editor's changes, so a render never uses stale timing.
  const timeline = await defaultTimeline(fresh);
  await updateEdit(id, { timeline });
  const info: Probe = await probe(rec.path);
  const fps = fpsOf(info);
  const work = path.join(await dir("tmp"), `${preview ? "preview" : "render"}-${id}`);
  // A preview: PREVIEW seconds round the moment asked for, in the film's own time (Myth vs Fact: cards included).
  const window = preview ? previewWindow(timeline, preview) : undefined;
  await rm(work, { recursive: true, force: true });

  onProgress?.(0.03, "Drawing the name plate");
  const layers = [];
  // In the film's own time: BG cut's poster comes before the doctor.
  const plate = timeline.myth ? spliceTimeline(timeline).plate : timeline.plate;
  if (plate) {
    layers.push(await plateLayer({ speaker: edit.speaker, format: timeline.format, start: plate.start, end: plate.end, pace: plate.pace, fps, dir: path.join(work, "plate") }));
  }
  const settings = withDefaults(edit.settings as never);

  // Myth vs Fact: the intro, title and question cards, and a light flash from each question card into the doctor.
  let myth: { clips: string[]; voice: string | null } | undefined;
  let bgcut: Parameters<typeof renderFilm>[0]["bgcut"];
  if (edit.kind === "bg-cut") {
    onProgress?.(0.03, "Cutting the doctor out of the background");
    const r = await bgcutPieces({ edit, timeline, rawPath: rec.path, fps, settings, work, onProgress, window });
    myth = r.myth;
    bgcut = r.bgcut;
    layers.push(...r.layers);
  } else if (timeline.myth) {
    if (!timeline.myth.cards.some((c) => c.kind === "question")) throw new Error("No question card has an answer yet: set the answers in the Questions tab.");
    onProgress?.(0.03, "Drawing the Myth vs Fact cards");
    const m = mythSettings(edit);
    // The doctor talking in the circle, as the sample; switched off, the photo given (else a frame of the recording).
    const moving = (edit.settings as { introClip?: boolean } | null)?.introClip !== false;
    const own = !moving && m.photo && insideStorage(m.photo) && existsSync(m.photo) ? m.photo : null;
    const photo = own ?? (await circleFromRecording(rec.path, timeline.segments, settings, fps, path.join(work, "photo"), !moving));
    const clips = await mythCardClips({ cards: timeline.myth.cards, speaker: edit.speaker, photo, fps });
    myth = { clips, voice: m.voice && insideStorage(m.voice) && existsSync(m.voice) ? m.voice : null };
    const ends = cardTimes(timeline.myth.cards).filter((c) => c.card.kind === "question").map((c) => c.end);
    layers.push(...(await leakLayers("short", fps, ends)));
  }

  let brolls: FilmBroll[] = edit.brolls
    .filter((b) => b.path)
    .map((b) => ({ slide: b.slide, kind: b.kind, path: b.path!, duration: b.duration, width: b.width, height: b.height, frame: b.settings as FilmBroll["frame"] }));
  // Patient testimonial: the patient's face blurred in their footage and in the b-roll.
  let testimonial: Parameters<typeof renderFilm>[0]["testimonial"];
  if (isPatientSpeaks(edit.kind)) {
    const r = await testimonialPieces({ edit, timeline, rawPath: rec.path, fps, settings, work, brolls, onProgress });
    brolls = r.brolls;
    testimonial = r.testimonial;
  }
  // Long patient testimonial: the patient's card at the bottom left (straight cuts in and out).
  if (edit.kind === "testimonial-long" && timeline.patientCard) {
    const card = patientCardRaster(patientCardLines(edit.speaker.name, patientSettings(edit.settings)));
    if (card) {
      await mkdir(path.join(work, "card"), { recursive: true });
      const file = path.join(work, "card", "patient-card.png");
      await writeFile(file, card.png);
      const { start, end } = timeline.patientCard;
      layers.push({ input: ["-loop", "1", "-framerate", fps, "-t", (end - start + 0.5).toFixed(3), "-i", file], chain: "format=rgba", x: String(card.left), y: String(card.top), start, end });
    }
  }
  // Patient testimonial told by the doctor: nothing is blurred: the b-roll is stock footage, not the patient
  // (the user's rule, 2026-12-16), unless the editor switched "Blur faces" on for a b-roll. Then the "Stay tuned for Part n" card.
  let doctorStory: Parameters<typeof renderFilm>[0]["doctorStory"];
  if (isDoctorTells(edit.kind)) {
    const blur = brolls.filter((b) => (edit.brolls.find((x) => x.slide === b.slide)?.settings as { hideFaces?: boolean } | null)?.hideFaces === true);
    if (blur.length) {
      if (!faceAvailable()) throw new Error("The face-blurring model is missing (tools/face). Install it to blur faces in the b-roll.");
      onProgress?.(0.04, "Blurring faces in the b-roll");
      const done = new Map<string, string>();
      for (const b of blur) done.set(b.path, await blurFacesInFile(b.path, b.kind, fps));
      brolls = brolls.map((b) => (done.has(b.path) ? { ...b, path: done.get(b.path)! } : b));
    }
    // The "Stay tuned for Part n" card is the Short's only.
    const part = edit.kind === "testimonial-doctor" ? doctorStoryPart(edit.settings) : null;
    doctorStory = { partCard: part ? await partCardClip({ hospital: edit.hospital, part, fps, dir: path.join(await dir("tmp"), "part-cards") }) : null };
  }
  // Ask the Expert: the recording of the question read aloud.
  const asked = isAskExpert(edit.kind) ? askSettings(edit.settings).voice : null;
  const askVoice = asked && insideStorage(asked) && existsSync(asked) ? { voice: asked } : null;
  const out = preview ? path.join(await dir("tmp"), "previews", `${id}.mp4`) : await newPath("films", `${id}.mp4`);
  if (preview) await mkdir(path.dirname(out), { recursive: true });
  // Made once per recording and kept, so later renders start straight away.
  if (settings.sound.denoise && !guard) {
    onProgress?.(0.04, "Cleaning the voice");
    await cleanVoice(rec.path);
  }
  onProgress?.(0.05, "Rendering");
  await renderFilm({
    raw: rec.path, probe: info, analysis, timeline, hospital: edit.hospital, brolls,
    settings, workDir: work, out, extraLayers: layers, myth, bgcut, testimonial, doctorStory, question: askVoice,
    // Kept between renders, so the next one makes again only what changed.
    pieceDir: await pieceFolder(id),
    thumbnail: edit.thumbnail_path && insideStorage(edit.thumbnail_path) && existsSync(edit.thumbnail_path) ? await framedThumbnail(edit.thumbnail_path, timeline.format, thumbnailFrameOf(edit.settings), work) : null,
    onProgress: (f) => onProgress?.(0.05 + f * 0.95, "Rendering"),
    ...(window ? { window } : {}),
  });
  if (!process.env.KEEP_RENDER_WORK) await rm(work, { recursive: true, force: true });
  if (preview) return out;
  await stat(out);
  // Every film must be 1080 pixels or more on its short side and 30 fps or more; check the file itself.
  const made = await probe(out);
  const side = Math.min(made.width, made.height);
  if (side < FILM_MIN.side || made.fps < FILM_MIN.fps - 0.01)
    throw new Error(`The film came out at ${made.width}×${made.height}, ${Math.round(made.fps * 100) / 100} fps; it must be at least ${FILM_MIN.side}p and ${FILM_MIN.fps} fps.`);
  return out;
}

import type { PreviewAt } from "@/lib/preview";
export type { PreviewAt };
/** How long a preview is, and how much of it comes before the moment asked for (seconds). */
export const PREVIEW = { length: 6, before: 2 };

/** The seconds of the film (its own time, cards included) a preview shows. */
export function previewWindow(t: Timeline, at: PreviewAt): { start: number; end: number; moment: number } {
  const cards = t.myth?.cards ?? [];
  const total = t.duration + cards.reduce((s, c) => s + c.length, 0);
  const film = at.film ?? (at.raw !== undefined ? toFinal(cards, toOutput(t.segments, at.raw)) : 0);
  const start = Math.max(0, Math.min(film - PREVIEW.before, total - PREVIEW.length + 2));
  // The still shown: the moment asked for, a little after it when it is where something starts (a panel's text has
  // slid in by then).
  const moment = Math.min(start + PREVIEW.length - 0.1, at.film ?? film + 0.6);
  return { start, end: start + PREVIEW.length, moment };
}

/**
 * The film's cover picture: the thumbnail as it is, or, when it was adjusted, framed to the film's shape as chosen
 * (Shorts 1080 × 1920, long videos 1920 × 1080).
 */
async function framedThumbnail(image: string, format: Format, frame: ThumbnailFrame, work: string): Promise<string> {
  if (isDefaultFrame(frame)) return image;
  const { w, h } = format === "long" ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 };
  await mkdir(work, { recursive: true });
  const out = path.join(work, "cover.jpg");
  await ffmpeg(["-v", "error", "-y", "-i", image, "-vf", thumbnailFilter(frame, w, h), "-frames:v", "1", "-q:v", "2", out]);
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
      // A preview being made uses the same saved pieces of the film: the render waits for it.
      await (await import("@/lib/preview")).previewIdle(id);
      // The background cut-out of other edits waits until this film is made.
      const out = await whileRendering(() => renderEdit(id, (p, m) => {
        report(p, m);
        if (Date.now() - last < 500) return;
        last = Date.now();
        writes = writes.then(() => updateEdit(id, { progress: p, message: m ?? null })).catch(() => {});
      }));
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
