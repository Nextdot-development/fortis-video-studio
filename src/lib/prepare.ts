import { spokenLanguageOf } from "@/lib/subtitle-language";
import { rename, stat, unlink } from "node:fs/promises";
import { withPlannedAnswers } from "@/lib/render/myth";
import path from "node:path";
import { partsInPlanOrder, placeClips, planClips } from "@/lib/plan/clips";
import { createEdit, createRecording, getEdit, updateEdit, upsertBroll, type Edit, type RecordingPart } from "@/lib/edits";
import { createJob, runJob, type Job, type Report } from "@/lib/jobs";
import { downloadDriveFile, resolveDriveLink } from "@/lib/media/drive";
import { joinParts } from "@/lib/media/join";
import { formatOf, probe } from "@/lib/media/probe";
import { silences } from "@/lib/media/audio";
import { editKind, isGuard, type EditKind } from "@/lib/edit-kinds";
import { cleanGuard } from "@/lib/render/guard";
import type { MythQuestion } from "@/lib/render/myth";
import type { Plan, Speaker } from "@/lib/plan/types";
import { dir, insideStorage, newPath } from "@/lib/storage";
import { isOffline, OfflineError, whenOnline } from "@/lib/net";
import { takeStored } from "@/lib/stored";
import { STORED } from "@/lib/stored-files";

/** A file the browser uploaded earlier (see /api/uploads), one already in the studio (`stored:…`, stored-files.ts) or a Google Drive link. */
export type FileRef = { upload: string; name: string } | { driveUrl: string };

export type NewEdit = {
  title: string;
  hospital: string | null;
  speaker: Speaker;
  plan: Plan | null;
  planSource: string | null;
  /** Recording parts in order. A Drive folder link expands to all its files in name order. */
  recording: FileRef[];
  brolls: { slide: number; file: FileRef }[];
  /** Optional thumbnail image, for Shorts and long videos alike. */
  thumbnail?: FileRef | null;
  /** What the edit makes (New edit's first step); sets the film's shape when the type has one. */
  kind?: EditKind | null;
  /** Where the video starts and ends in the recording (seconds), when set on New edit; else the planning document's. */
  range?: { start: number | null; end: number | null } | null;
  /** Myth vs Fact: the myths (one per question card), the recording of them read aloud, and the doctor's photo. */
  myth?: { questions: string[]; voice?: FileRef | null; photo?: FileRef | null; subtitles?: boolean; introClip?: boolean } | null;
  /** Ask the Expert: the recording of the question read aloud. */
  question?: { voice?: FileRef | null } | null;
  /** Guard of Honour: the lines of tribute, in order; left out: the sample's, with the hospital's name. */
  guard?: { lines: string[] } | null;
  /** A planning document link that could not be read for want of the internet: read once it is back. */
  planPending?: string | null;
};

const UPLOAD_ID = /^[0-9a-f-]{36}(\.[a-z0-9]{1,8})?$/;
const PHOTO = /\.(jpe?g|png|webp|gif|bmp|heic|avif)$/i;

export async function uploadPath(id: string): Promise<string> {
  if (!UPLOAD_ID.test(id)) throw new Error("Unknown upload");
  const p = path.join(await dir("uploads"), id);
  await stat(p).catch(() => {
    throw new Error("The uploaded file is missing. Upload it again.");
  });
  return p;
}

/**
 * Brings every referenced file into storage/uploads. Drive files are downloaded with progress. `wait`: without the
 * internet, waits for it and goes on (an edit being made in the background); else says the internet is needed.
 */
async function fetchAll(refs: FileRef[], report: (fraction: number, message: string) => void, wait = false) {
  const out: { path: string; name: string; source: string | null }[] = [];
  const expanded: ({ upload: string; name: string } | { driveId: string; name: string; url: string })[] = [];
  const net = <T,>(work: () => Promise<T>, fraction: number, what: string): Promise<T> =>
    wait
      ? whenOnline(work, () => report(fraction, `Waiting for the internet to download ${what} from Google Drive`))
      : work().catch((err) => {
          throw isOffline(err) ? new OfflineError("No internet connection: Google Drive files can be added once the computer is back online.") : err;
        });
  for (const ref of refs) {
    if ("upload" in ref) expanded.push(ref);
    else for (const f of await net(() => resolveDriveLink(ref.driveUrl), 0, "the files")) expanded.push({ driveId: f.id, name: f.name, url: ref.driveUrl });
  }
  for (const [i, ref] of expanded.entries()) {
    if ("upload" in ref) {
      // A file already in the studio is linked, so the edit it is in keeps its own.
      out.push({ path: ref.upload.startsWith(STORED) ? await takeStored(ref.upload) : await uploadPath(ref.upload), name: ref.name, source: null });
      continue;
    }
    const dest = await newPath("uploads", ref.name || ".mp4");
    const got = await net(
      () =>
        downloadDriveFile(ref.driveId, dest, (received, total) => {
          const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
          report((i + (total ? received / total : 0)) / expanded.length, `Downloading ${ref.name || "file"}: ${mb(received)}${total ? ` of ${mb(total)}` : ""}`);
        }),
      i / expanded.length,
      ref.name || "the file",
    );
    out.push({ path: dest, name: ref.name || got.name, source: ref.url });
  }
  return out;
}

/** `format`: the shape the chosen type needs; else it follows the recording (portrait → Short). */
export async function prepareRecording(editId: string, refs: FileRef[], report: Report, format: "short" | "long" | null = null, plan: Plan | null = null, speech = true, wait = false) {
  // Camera files the planning sheet names are joined in its order.
  const fetched = partsInPlanOrder(plan, await fetchAll(refs, (f, m) => report(f * 0.6, m), wait));
  if (!fetched.length) throw new Error("No recording was given.");
  // Kept as parts (in storage/recording-parts) so they can be removed, added to or reordered later.
  const parts: RecordingPart[] = [];
  for (const p of fetched) {
    const kept = await newPath("recording-parts", p.name || ".mp4");
    await rename(p.path, kept);
    parts.push({ path: kept, name: p.name, duration: (await probe(kept)).duration });
  }
  const rec = await recordingFromParts(parts, (f, m) => report(0.6 + f * 0.35, m));
  await updateEdit(editId, { recording_id: rec.id, format: format ?? formatOf({ width: rec.width ?? 0, height: rec.height ?? 0 }), ...(plan && planClips(plan).length ? { plan: placeClips(plan, parts) } : {}) });
  // The voice's background noise is taken out once per recording (DeepFilterNet, ~1/6 of the recording's length);
  // started now, in the background, so the first render does not wait for it. A render that comes first waits
  // for this same run.
  if (speech) void import("@/lib/media/voice").then(({ cleanVoice }) => cleanVoice(rec.path!)).catch(() => {});
}

/**
 * A recording made of these parts, in order: one part is the recording itself; several are joined into a new file
 * (the parts are kept). `report`: 0 → 1.
 */
async function recordingFromParts(parts: RecordingPart[], report: Report) {
  if (!parts.length) throw new Error("No recording was given.");
  let dest = parts[0].path;
  let info;
  if (parts.length === 1) info = await probe(dest);
  else {
    dest = await newPath("recordings", parts[0].name || ".mp4");
    report(0, `Joining ${parts.length} parts`);
    info = (await joinParts(parts.map((p) => p.path), dest, (f) => report(f, `Joining ${parts.length} parts`), true)).probe;
  }
  if (!info.video) throw new Error("The recording has no video.");
  return createRecording({
    path: dest,
    original_name: parts.map((p) => p.name).join(" + "),
    size_bytes: (await stat(dest)).size,
    duration: info.duration,
    width: info.width,
    height: info.height,
    fps: info.fps,
    probe: info,
    parts,
  });
}

/** A recording's parts as a list: its own, or (joined before parts were kept) the whole recording as one. */
export function partsOf(rec: { path: string | null; original_name: string; duration: number | null; parts?: RecordingPart[] | null }): RecordingPart[] {
  if (rec.parts?.length) return rec.parts;
  return rec.path ? [{ path: rec.path, name: rec.original_name, duration: rec.duration ?? 0 }] : [];
}

/** Speech in Hindi is also written in Hindi, for the Cuts tab: in the background, as it takes minutes. */
/** Speech in Hindi or Marathi: its words as spoken are written in the background, to show beside the English. */
function writeHindi(editId: string, heard: { translated?: boolean; from?: "hi" | "mr" }[] | null) {
  const language = spokenLanguageOf(heard);
  if (!language) return;
  void (async () => {
    const { nativeTranscript } = await import("@/lib/render");
    const { nativeAvailable } = await import("@/lib/media/native");
    const rec = (await getEdit(editId))?.recording;
    if (rec?.path && nativeAvailable(language)) await nativeTranscript(rec, language);
  })().catch((err) => console.error(`Writing the transcript as spoken of edit ${editId} failed:`, err));
}

/**
 * Myth vs Fact: each myth that is a row of the planning sheet takes its answer's times from it, fitted to what is said.
 * Done once the recording's files are joined (the sheet's times may be per file) and transcribed. Others keep theirs.
 */
async function plannedMythAnswers(editId: string) {
  const edit = await getEdit(editId);
  const myth = (edit?.settings as { myth?: { questions?: MythQuestion[] } } | undefined)?.myth;
  if (!edit?.plan || edit.kind !== "myth-fact" || !myth?.questions?.length) return;
  const planned = withPlannedAnswers(myth.questions.map((q) => q.text), edit.plan, edit.recording?.transcript ?? null);
  const questions = myth.questions.map((q, i) => (planned[i].answer ? planned[i] : q));
  await updateEdit(editId, { settings: { ...edit.settings, myth: { ...myth, questions } } });
}

/** The recording's new make-up: its parts (by their place in partsOf) and new files, in the order wanted. */
export type PartsChange = ({ part: number } | { file: FileRef })[];

/**
 * Remakes an edit's recording from its parts in a new order, without some, or with new files, then transcribes it and
 * rebuilds the edit as when it was first prepared. Cuts and times set by hand belong to the old recording's times, so
 * they are cleared. Runs in the background; the edit shows "Preparing" meanwhile.
 */
export async function changeRecordingParts(editId: string, change: PartsChange): Promise<void> {
  const edit = await getEdit(editId);
  if (!edit?.recording) throw new Error("The edit has no recording yet.");
  const old = edit.recording;
  const current = partsOf(old);
  if (!change.length) throw new Error("Keep at least one part of the recording.");
  for (const c of change) if ("part" in c && !current[c.part]) throw new Error("A part of the recording is no longer there. Reload and try again.");
  await updateEdit(editId, { status: "preparing", progress: 0, message: "Changing the recording" });
  const job = await createJob("join", { refs: change.length, brolls: 0 }, editId);
  void runJob(job, async (report) => {
    const progress: Report = (p, m) => {
      report(p, m);
      void updateEdit(editId, { progress: p * 0.9, message: m ?? null }).catch(() => {});
    };
    try {
      const fresh = await fetchAll(change.flatMap((c) => ("file" in c ? [c.file] : [])), (f, m) => progress(f * 0.4, m), true);
      let n = 0;
      const parts: RecordingPart[] = [];
      for (const c of change) {
        if ("part" in c) parts.push(current[c.part]);
        else {
          const p = fresh[n++];
          const kept = await newPath("recording-parts", p.name || ".mp4");
          await rename(p.path, kept);
          parts.push({ path: kept, name: p.name, duration: (await probe(kept)).duration });
        }
      }
      const rec = await recordingFromParts(parts, (f, m) => progress(0.4 + f * 0.4, m));
      // Times set by hand were in the old recording's seconds.
      const settings = { ...edit.settings } as Record<string, unknown>;
      for (const k of ["segments", "plate", "captions", "framedFromFace"]) delete settings[k];
      const clips = edit.plan && planClips(edit.plan).length ? placeClips(edit.plan, parts) : null;
      if (clips && edit.kind === "myth-fact") {
        // Answers were in the old recording's times: taken from the sheet again, else found in the transcript.
        const myth = (settings.myth ?? {}) as { questions?: MythQuestion[] };
        settings.myth = { ...myth, questions: (myth.questions ?? []).map((q) => ({ text: q.text })) };
      }
      await updateEdit(editId, { recording_id: rec.id, settings, ...(clips ? { plan: clips } : {}) });
      const guard = isGuard(edit.kind);
      if (!guard) void import("@/lib/media/voice").then(({ cleanVoice }) => cleanVoice(rec.path!)).catch(() => {});
      const { defaultTimeline, ensureBgcutFraming, recordingTranscript } = await import("@/lib/render");
      if (!guard) writeHindi(editId, await recordingTranscript(rec, (f) => progress(0.82 + f * 0.15, `Transcribing speech · ${Math.round(f * 100)}%`)));
      if (clips) await plannedMythAnswers(editId);
      if (!guard) await applyChannelLook(editId).catch(() => {});
      await ensureBgcutFraming(editId).catch(() => {});
      progress(0.99, "Building the edit");
      const timeline = await defaultTimeline((await getEdit(editId))!);
      if (!guard) timeline.warnings.push("The recording was changed: cuts, the name plate's times and answer times set by hand were cleared. Check the b-roll times.");
      // The old recording's files go before the edit shows as ready, so it is never ready with them half deleted.
      await dropRecording(old, parts);
      await updateEdit(editId, { status: "review", progress: 0, message: null, timeline });
      // BG cut: the doctor is cut out in the background from now, so Render finds it done.
      if (edit.kind === "bg-cut") (await import("@/lib/render")).warmCutout(editId);
    } catch (err) {
      await updateEdit(editId, { status: "failed", message: (err as Error).message.slice(0, 500) });
      throw err;
    }
  }).catch(() => {});
}

/** The old recording's files, once no edit uses it, except the parts the new recording is made of. */
async function dropRecording(old: { id: string; path: string | null; original_name: string; duration: number | null; parts?: RecordingPart[] | null }, keep: RecordingPart[]) {
  const { db } = await import("@/lib/db");
  const [{ n }] = await (await db()).query<{ n: number }>("select count(*)::int as n from edits where recording_id = $1", [old.id]);
  if (n > 0) return;
  const kept = new Set(keep.map((p) => p.path));
  const files = new Set([old.path, ...(old.parts ?? []).map((p) => p.path)].filter((p): p is string => !!p));
  for (const f of files) if (!kept.has(f) && insideStorage(f)) await unlink(f).catch(() => {});
  await (await db()).query("update recordings set deleted_at = now(), path = null where id = $1", [old.id]);
}

export async function prepareBroll(editId: string, slide: number, ref: FileRef, wait = false) {
  const [file] = await fetchAll([ref], () => {}, wait);
  const dest = await newPath("broll", file.name);
  await rename(file.path, dest);
  const info = await probe(dest).catch(() => null);
  const photo = PHOTO.test(file.name) || !info?.video || info.duration < 0.1 || info.video.codec === "mjpeg";
  const { db } = await import("@/lib/db");
  const [old] = await (await db()).query<{ path: string | null }>("select path from brolls where edit_id = $1 and slide = $2", [editId, slide]);
  await upsertBroll({
    edit_id: editId,
    slide,
    kind: photo ? "photo" : "video",
    path: dest,
    source_url: "driveUrl" in ref ? ref.driveUrl : null,
    original_name: file.name,
    duration: photo ? null : (info?.duration ?? null),
    width: info?.width ?? null,
    height: info?.height ?? null,
  });
  // Replaced: the old video goes (and what was made from it), unless another b-roll is the same file.
  if (old?.path && old.path !== dest && insideStorage(old.path)) {
    const [{ n }] = await (await db()).query<{ n: number }>("select count(*)::int as n from brolls where path = $1", [old.path]);
    if (!n) {
      const { dropCachesOf } = await import("@/lib/media/cache-owner");
      await dropCachesOf(old.path);
      await unlink(old.path).catch(() => {});
    }
  }
}

/** Image formats a thumbnail may be (what FFmpeg reads as a single picture). */
const IMAGE_CODECS = new Set(["mjpeg", "png", "webp", "bmp", "gif", "tiff"]);

/** Sets the edit's thumbnail from an upload or Drive link, replacing any earlier one. Only still images are taken. */
export async function setThumbnail(editId: string, ref: FileRef, wait = false) {
  const [file] = await fetchAll([ref], () => {}, wait);
  const info = await probe(file.path).catch(() => null);
  if (!info?.video || !IMAGE_CODECS.has(info.video.codec) || info.duration > 0.5) {
    await unlink(file.path).catch(() => {});
    throw new Error("The thumbnail must be an image (JPG, PNG or WebP).");
  }
  const dest = await newPath("thumbnails", file.name || ".jpg");
  await rename(file.path, dest);
  const before = (await getEdit(editId))?.thumbnail_path;
  await updateEdit(editId, { thumbnail_path: dest });
  if (before && insideStorage(before)) await unlink(before).catch(() => {});
}

/**
 * Myth vs Fact files: the questions read aloud (sound only) or the doctor's photo for the intro card (a still image).
 * Replaces an earlier one; `ref` null removes it. The timeline is rebuilt by the caller.
 */
export async function setMythFile(editId: string, which: "voice" | "photo", ref: FileRef | null, wait = false) {
  const edit = await getEdit(editId);
  if (!edit) throw new Error("Edit not found.");
  const myth = { questions: [], ...((edit.settings as { myth?: Record<string, unknown> }).myth ?? {}) } as { questions: unknown[]; voice?: string | null; photo?: string | null };
  const before = myth[which] ?? null;
  let dest: string | null = null;
  if (ref) {
    const [file] = await fetchAll([ref], () => {}, wait);
    const info = await probe(file.path).catch(() => null);
    const ok = which === "voice" ? !!info?.audio && info.duration > 0.5 : !!info?.video && IMAGE_CODECS.has(info.video.codec) && info.duration <= 0.5;
    if (!ok) {
      await unlink(file.path).catch(() => {});
      throw new Error(which === "voice" ? "The question voice must be a sound file (MP3, WAV or M4A)." : "The doctor's photo must be an image (JPG, PNG or WebP).");
    }
    dest = await newPath("myth", file.name || (which === "voice" ? ".mp3" : ".jpg"));
    await rename(file.path, dest);
  }
  await updateEdit(editId, { settings: { ...edit.settings, myth: { ...myth, [which]: dest } } });
  if (before && before !== dest && insideStorage(before)) await unlink(before).catch(() => {});
}

/**
 * Ask the Expert: the question read aloud (a sound file). Kept with where its speech starts and ends, so the question's
 * shot is as long as it needs (ask-expert.ts). Replaces an earlier one; `ref` null removes it. The timeline is rebuilt
 * by the caller.
 */
export async function setQuestionVoice(editId: string, ref: FileRef | null, wait = false) {
  const edit = await getEdit(editId);
  if (!edit) throw new Error("Edit not found.");
  const before = (edit.settings as { question?: { voice?: string | null } }).question?.voice ?? null;
  let question: { voice: string; from: number; to: number } | null = null;
  if (ref) {
    const [file] = await fetchAll([ref], () => {}, wait);
    const info = await probe(file.path).catch(() => null);
    if (!info?.audio || info.duration <= 0.5) {
      await unlink(file.path).catch(() => {});
      throw new Error("The question voice must be a sound file (MP3, WAV or M4A).");
    }
    // Its speech: the silence before and after it left out.
    const quiet = await silences(file.path, -45, 0.1);
    const from = quiet[0]?.start === 0 ? quiet[0].end : 0;
    const last = quiet.at(-1);
    const to = last && last.end >= info.duration - 0.05 && last.start > from ? last.start : info.duration;
    if (to - from < 0.3) {
      await unlink(file.path).catch(() => {});
      throw new Error("No speech was found in the question voice.");
    }
    const dest = await newPath("myth", file.name || ".mp3");
    await rename(file.path, dest);
    question = { voice: dest, from: Math.round(from * 1000) / 1000, to: Math.round(to * 1000) / 1000 };
  }
  const settings = { ...edit.settings } as Record<string, unknown>;
  if (question) settings.question = question;
  else delete settings.question;
  await updateEdit(editId, { settings });
  if (before && before !== question?.voice && insideStorage(before)) await unlink(before).catch(() => {});
}

/** Removes the edit's thumbnail (it is optional). */
export async function clearThumbnail(editId: string) {
  const before = (await getEdit(editId))?.thumbnail_path;
  await updateEdit(editId, { thumbnail_path: null });
  if (before && insideStorage(before)) await unlink(before).catch(() => {});
}

/**
 * Measures the edit's shot and stores the channel look as its colour correction (enhance.ts channelLook), at full
 * strength. Leaves an edit alone whose colour the editor has already set.
 */
export async function applyChannelLook(editId: string) {
  const edit = await getEdit(editId);
  const rec = edit?.recording;
  if (!edit || !rec?.path || !edit.format) return;
  if ((edit.settings as { colour?: unknown }).colour) return;
  const { measureLook } = await import("@/lib/render/look");
  const { channelLook } = await import("@/lib/render/enhance");
  const { CANVAS, DEFAULT_COLOUR, withDefaults } = await import("@/lib/render/settings");
  const look = await measureLook(rec.path, rec.duration ?? 10, withDefaults(edit.settings as never).framing, CANVAS[edit.format]);
  if (!look) return;
  const c = channelLook(look);
  const colour = { ...DEFAULT_COLOUR, autoTemperature: c.temperature, autoExposure: c.exposure, autoContrast: c.contrast, autoSaturation: c.saturation, autoBlacks: c.blacks, enhance: 1 };
  await updateEdit(editId, { settings: { ...edit.settings, colour } });
}

/** Creates the edit and starts preparing it in the background. */
export async function startEdit(input: NewEdit): Promise<{ edit: Edit; done: Promise<void> }> {
  // Their answers' times come once the recording is ready (plannedMythAnswers), else are found in the transcript.
  const questions: MythQuestion[] = (input.myth?.questions ?? []).map((q) => q.trim().slice(0, 300)).filter(Boolean).map((text) => ({ text }));
  // Only what was set: an empty field leaves the planning document's start or end in place.
  const set = { ...(input.range?.start != null ? { start: input.range.start } : {}), ...(input.range?.end != null ? { end: input.range.end } : {}) };
  const range = Object.keys(set).length ? { range: set } : {};
  const edit = await createEdit({ ...input, settings: { ...(input.kind === "myth-fact" ? { myth: { questions }, ...(input.myth?.subtitles === false ? { subtitles: false } : {}), ...(input.myth?.introClip === false ? { introClip: false } : {}) } : {}), ...(isGuard(input.kind) && input.guard ? { guard: cleanGuard({ lines: input.guard.lines.map((text) => ({ text })) }) } : {}), ...range } });
  // The input is kept with the job, so an edit still waiting for the internet carries on after a restart.
  const job = await createJob("join", { refs: input.recording.length, brolls: input.brolls.length, input }, edit.id);
  return { edit, done: prepareNew(edit, input, job) };
}

/**
 * Edits whose preparation was cut short by a restart before their recording arrived (waiting for the internet, or
 * downloading): prepared again from the start. Returns their jobs' ids (the rest are failed as interrupted).
 */
export async function resumeWaitingEdits(): Promise<string[]> {
  const { db } = await import("@/lib/db");
  const rows = await (await db()).query<{ id: string; edit_id: string; payload: { input?: NewEdit } }>(
    `select j.id, j.edit_id, j.payload from jobs j join edits e on e.id = j.edit_id
     where j.kind = 'join' and j.status in ('queued', 'running') and j.payload ? 'input' and e.recording_id is null and e.status = 'preparing'`,
  );
  for (const r of rows) {
    const edit = await getEdit(r.edit_id);
    const { getJob } = await import("@/lib/jobs");
    const job = await getJob(r.id);
    if (edit && job && r.payload.input) void prepareNew(edit, r.payload.input, job).catch(() => {});
  }
  return rows.map((r) => r.id);
}

/** Prepares a new edit in the background: its files, its plan (read once the internet is there), the first timeline. */
function prepareNew(edit: Edit, input: NewEdit, job: Job): Promise<void> {
  return runJob(job, async (report) => {
    let writes = Promise.resolve();
    let last = 0;
    const progress: Report = (p, m) => {
      report(p, m);
      if (Date.now() - last < 400) return;
      last = Date.now();
      writes = writes.then(() => updateEdit(edit.id, { progress: p * 0.9, message: m ?? null })).catch(() => {});
    };
    try {
      let plan = input.plan;
      if (!plan && input.planPending) {
        // Read now that the internet is back (it waits for it); b-roll it links to is added in the edit.
        const url = input.planPending;
        const { readPlanLink } = await import("@/lib/plan/link");
        plan = await whenOnline(() => readPlanLink(url), () => progress(0, "Waiting for the internet to read the planning document"));
        await updateEdit(edit.id, { plan, plan_source: url } as never);
      }
      await prepareRecording(edit.id, input.recording, progress, editKind(input.kind)?.format ?? null, plan, !isGuard(input.kind), true);
      for (const [i, b] of input.brolls.entries()) {
        progress(0.95, `B-roll ${i + 1} of ${input.brolls.length}`);
        await prepareBroll(edit.id, b.slide, b.file, true);
      }
      const guard = isGuard(input.kind);
      // The thumbnail is optional: if it cannot be used, the edit goes on without it and says why.
      let thumbnailProblem: string | null = null;
      if (input.thumbnail) {
        progress(0.95, "Thumbnail");
        await setThumbnail(edit.id, input.thumbnail, true).catch((err: Error) => (thumbnailProblem = `Thumbnail not added: ${err.message}`));
      }
      // Myth vs Fact files are optional too: a file that cannot be used is reported, the edit goes on.
      const mythProblems: string[] = [];
      for (const which of ["voice", "photo"] as const) {
        const ref = input.kind === "myth-fact" ? input.myth?.[which] : null;
        if (!ref) continue;
        progress(0.95, which === "voice" ? "Question voice" : "Doctor's photo");
        await setMythFile(edit.id, which, ref, true).catch((err: Error) => mythProblems.push(`${which === "voice" ? "Question voice" : "Doctor's photo"} not added: ${err.message}`));
      }
      if (input.kind === "ask-expert" && input.question?.voice) {
        progress(0.95, "Question voice");
        await setQuestionVoice(edit.id, input.question.voice, true).catch((err: Error) => mythProblems.push(`Question voice not added: ${err.message}`));
      }
      const { defaultTimeline, recordingTranscript, transcribeMythVoice } = await import("@/lib/render");
      const rec = (await getEdit(edit.id))!.recording;
      if (rec && !guard) writeHindi(edit.id, await recordingTranscript(rec, (f) => progress(0.96 + f * 0.03, `Transcribing speech · ${Math.round(f * 100)}%`)));
      await plannedMythAnswers(edit.id);
      // Myth vs Fact: the question voice is matched to the myths by what it says.
      if (edit.kind === "myth-fact") {
        progress(0.99, "Transcribing the question voice");
        await transcribeMythVoice((await getEdit(edit.id))!);
      }
      progress(0.99, guard ? "Building the edit" : "Finding pauses and building the edit");
      const timeline = await defaultTimeline((await getEdit(edit.id))!);
      // The channel look: the doctor's shot measured and corrected towards the channel's films (on at full strength;
      // the Colour tab changes its strength or turns it off). A shot that cannot be measured is left as recorded.
      if (!guard) {
        progress(0.995, "Matching the channel's colour and lighting");
        await applyChannelLook(edit.id).catch(() => {});
      }
      // BG cut: the doctor framed as in its sample (less room above the head), shown in the Framing tab.
      if (input.kind === "bg-cut") {
        progress(0.996, "Framing the doctor");
        const { ensureBgcutFraming } = await import("@/lib/render");
        await ensureBgcutFraming(edit.id).catch(() => {});
      }
      if (thumbnailProblem) timeline.warnings.push(thumbnailProblem);
      timeline.warnings.push(...mythProblems);
      await writes;
      await updateEdit(edit.id, { status: "review", progress: 0, message: null, timeline });
      if (input.kind === "bg-cut") (await import("@/lib/render")).warmCutout(edit.id);
    } catch (err) {
      await writes;
      await updateEdit(edit.id, { status: "failed", message: (err as Error).message.slice(0, 500) });
      throw err;
    }
  });
}

/** The files an older recording was joined from, by name ("C7696.MP4 + C7697.MP4" → two), when its parts were not kept. */
export const joinedNames = (rec: { original_name: string; parts?: RecordingPart[] | null }): string[] =>
  rec.parts?.length ? [] : rec.original_name.split(" + ").map((n) => n.trim()).filter(Boolean);

/**
 * An older recording (joined before parts were kept) split back into the files it was joined from, so they can be
 * rearranged: the joins found where the picture jumps from one file to the next, each stretch saved as a part. The
 * recording itself is unchanged, so nothing in the edit moves. Runs in the background.
 */
export async function splitRecordingIntoParts(editId: string): Promise<void> {
  const edit = await getEdit(editId);
  const rec = edit?.recording;
  if (!rec?.path) throw new Error("The raw recording is not available.");
  const names = joinedNames(rec);
  if (names.length < 2) throw new Error("This recording is one file: there is nothing to split.");
  const status = edit!.status;
  await updateEdit(editId, { status: "preparing", progress: 0, message: `Finding the ${names.length} files in the recording` });
  void (async () => {
    try {
      const { cutPart, findJoins } = await import("@/lib/media/split");
      const duration = rec.duration ?? (await probe(rec.path!)).duration;
      const joins = await findJoins(rec.path!, names.length, duration);
      const bounds = [0, ...joins, duration];
      const parts: RecordingPart[] = [];
      for (let i = 0; i < names.length; i++) {
        await updateEdit(editId, { progress: 0.3 + (0.7 * i) / names.length, message: `Saving ${names[i]}` });
        const out = await newPath("recording-parts", names[i] || ".mp4");
        await cutPart(rec.path!, bounds[i], bounds[i + 1], out);
        parts.push({ path: out, name: names[i], duration: Math.round((bounds[i + 1] - bounds[i]) * 1000) / 1000 });
      }
      const { db } = await import("@/lib/db");
      await (await db()).query("update recordings set parts = $2::text::jsonb where id = $1", [rec.id, JSON.stringify(parts)]);
      await updateEdit(editId, { status, progress: 0, message: null });
    } catch (err) {
      await updateEdit(editId, { status, progress: 0, message: null });
      console.error(`Splitting the recording of edit ${editId} failed:`, err);
      const { getEdit: fresh } = await import("@/lib/edits");
      const e = await fresh(editId);
      // Said where the edit's notes are shown.
      const t = e?.timeline as { warnings?: string[] } | null | undefined;
      if (t) await updateEdit(editId, { timeline: { ...t, warnings: [...(t.warnings ?? []), `The recording could not be split into its files: ${(err as Error).message}`] } as never });
    }
  })();
}
