import { rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { createEdit, createRecording, getEdit, updateEdit, upsertBroll, type Edit } from "@/lib/edits";
import { createJob, runJob, type Report } from "@/lib/jobs";
import { downloadDriveFile, resolveDriveLink } from "@/lib/media/drive";
import { joinParts } from "@/lib/media/join";
import { formatOf, probe } from "@/lib/media/probe";
import { editKind, type EditKind } from "@/lib/edit-kinds";
import type { MythQuestion } from "@/lib/render/myth";
import type { Plan, Speaker } from "@/lib/plan/types";
import { dir, insideStorage, newPath } from "@/lib/storage";

/** A file the browser uploaded earlier (see /api/uploads) or a Google Drive link. */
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
  /** Myth vs Fact: the myths (one per question card), the recording of them read aloud, and the doctor's photo. */
  myth?: { questions: string[]; voice?: FileRef | null; photo?: FileRef | null } | null;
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

/** Brings every referenced file into storage/uploads. Drive files are downloaded with progress. */
async function fetchAll(refs: FileRef[], report: (fraction: number, message: string) => void) {
  const out: { path: string; name: string; source: string | null }[] = [];
  const expanded: ({ upload: string; name: string } | { driveId: string; name: string; url: string })[] = [];
  for (const ref of refs) {
    if ("upload" in ref) expanded.push(ref);
    else for (const f of await resolveDriveLink(ref.driveUrl)) expanded.push({ driveId: f.id, name: f.name, url: ref.driveUrl });
  }
  for (const [i, ref] of expanded.entries()) {
    if ("upload" in ref) {
      out.push({ path: await uploadPath(ref.upload), name: ref.name, source: null });
      continue;
    }
    const dest = await newPath("uploads", ref.name || ".mp4");
    const got = await downloadDriveFile(ref.driveId, dest, (received, total) => {
      const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
      report((i + (total ? received / total : 0)) / expanded.length, `Downloading ${ref.name || "file"}: ${mb(received)}${total ? ` of ${mb(total)}` : ""}`);
    });
    out.push({ path: dest, name: ref.name || got.name, source: ref.url });
  }
  return out;
}

/** `format`: the shape the chosen type needs; else it follows the recording (portrait → Short). */
export async function prepareRecording(editId: string, refs: FileRef[], report: Report, format: "short" | "long" | null = null) {
  const parts = await fetchAll(refs, (f, m) => report(f * 0.6, m));
  if (!parts.length) throw new Error("No recording was given.");
  const dest = await newPath("recordings", parts[0].name || ".mp4");
  let info;
  if (parts.length === 1) {
    await rename(parts[0].path, dest);
    info = await probe(dest);
  } else {
    report(0.6, `Joining ${parts.length} parts`);
    info = (await joinParts(parts.map((p) => p.path), dest, (f) => report(0.6 + f * 0.35, `Joining ${parts.length} parts`))).probe;
  }
  if (!info.video) throw new Error("The recording has no video.");
  const rec = await createRecording({
    path: dest,
    original_name: parts.map((p) => p.name).join(" + "),
    size_bytes: (await stat(dest)).size,
    duration: info.duration,
    width: info.width,
    height: info.height,
    fps: info.fps,
    probe: info,
  });
  await updateEdit(editId, { recording_id: rec.id, format: format ?? formatOf(info) });
  // The voice's background noise is taken out once per recording (DeepFilterNet, ~1/6 of the recording's length);
  // started now, in the background, so the first render does not wait for it. A render that comes first waits
  // for this same run.
  void import("@/lib/media/voice").then(({ cleanVoice }) => cleanVoice(dest)).catch(() => {});
}

export async function prepareBroll(editId: string, slide: number, ref: FileRef) {
  const [file] = await fetchAll([ref], () => {});
  const dest = await newPath("broll", file.name);
  await rename(file.path, dest);
  const info = await probe(dest).catch(() => null);
  const photo = PHOTO.test(file.name) || !info?.video || info.duration < 0.1 || info.video.codec === "mjpeg";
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
}

/** Image formats a thumbnail may be (what FFmpeg reads as a single picture). */
const IMAGE_CODECS = new Set(["mjpeg", "png", "webp", "bmp", "gif", "tiff"]);

/** Sets the edit's thumbnail from an upload or Drive link, replacing any earlier one. Only still images are taken. */
export async function setThumbnail(editId: string, ref: FileRef) {
  const [file] = await fetchAll([ref], () => {});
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
export async function setMythFile(editId: string, which: "voice" | "photo", ref: FileRef | null) {
  const edit = await getEdit(editId);
  if (!edit) throw new Error("Edit not found.");
  const myth = { questions: [], ...((edit.settings as { myth?: Record<string, unknown> }).myth ?? {}) } as { questions: unknown[]; voice?: string | null; photo?: string | null };
  const before = myth[which] ?? null;
  let dest: string | null = null;
  if (ref) {
    const [file] = await fetchAll([ref], () => {});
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

/** Removes the edit's thumbnail (it is optional). */
export async function clearThumbnail(editId: string) {
  const before = (await getEdit(editId))?.thumbnail_path;
  await updateEdit(editId, { thumbnail_path: null });
  if (before && insideStorage(before)) await unlink(before).catch(() => {});
}

/** Creates the edit and starts preparing it in the background. */
export async function startEdit(input: NewEdit): Promise<{ edit: Edit; done: Promise<void> }> {
  const questions: MythQuestion[] = (input.myth?.questions ?? []).map((q) => q.trim()).filter(Boolean).map((text) => ({ text: text.slice(0, 300) }));
  const edit = await createEdit({ ...input, settings: input.kind === "myth-fact" ? { myth: { questions } } : undefined });
  const job = await createJob("join", { refs: input.recording.length, brolls: input.brolls.length }, edit.id);
  const done = runJob(job, async (report) => {
    let writes = Promise.resolve();
    let last = 0;
    const progress: Report = (p, m) => {
      report(p, m);
      if (Date.now() - last < 400) return;
      last = Date.now();
      writes = writes.then(() => updateEdit(edit.id, { progress: p * 0.9, message: m ?? null })).catch(() => {});
    };
    try {
      await prepareRecording(edit.id, input.recording, progress, editKind(input.kind)?.format ?? null);
      for (const [i, b] of input.brolls.entries()) {
        progress(0.95, `B-roll ${i + 1} of ${input.brolls.length}`);
        await prepareBroll(edit.id, b.slide, b.file);
      }
      // The thumbnail is optional: if it cannot be used, the edit goes on without it and says why.
      let thumbnailProblem: string | null = null;
      if (input.thumbnail) {
        progress(0.95, "Thumbnail");
        await setThumbnail(edit.id, input.thumbnail).catch((err: Error) => (thumbnailProblem = `Thumbnail not added: ${err.message}`));
      }
      // Myth vs Fact files are optional too: a file that cannot be used is reported, the edit goes on.
      const mythProblems: string[] = [];
      for (const which of ["voice", "photo"] as const) {
        const ref = input.kind === "myth-fact" ? input.myth?.[which] : null;
        if (!ref) continue;
        progress(0.95, which === "voice" ? "Question voice" : "Doctor's photo");
        await setMythFile(edit.id, which, ref).catch((err: Error) => mythProblems.push(`${which === "voice" ? "Question voice" : "Doctor's photo"} not added: ${err.message}`));
      }
      const { defaultTimeline, recordingTranscript } = await import("@/lib/render");
      const rec = (await getEdit(edit.id))!.recording;
      if (rec) await recordingTranscript(rec, (f) => progress(0.96 + f * 0.03, `Transcribing speech · ${Math.round(f * 100)}%`));
      progress(0.99, "Finding pauses and building the edit");
      const timeline = await defaultTimeline((await getEdit(edit.id))!);
      if (thumbnailProblem) timeline.warnings.push(thumbnailProblem);
      timeline.warnings.push(...mythProblems);
      await writes;
      await updateEdit(edit.id, { status: "review", progress: 0, message: null, timeline });
    } catch (err) {
      await writes;
      await updateEdit(edit.id, { status: "failed", message: (err as Error).message.slice(0, 500) });
      throw err;
    }
  });
  return { edit, done };
}
