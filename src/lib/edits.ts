import { rm, unlink } from "node:fs/promises";
import path from "node:path";
import { britishPlan, britishSpeaker, britishWords } from "@/lib/british";
import { db, json } from "@/lib/db";
import type { Plan, Speaker } from "@/lib/plan/types";
import type { EditKind } from "@/lib/edit-kinds";
import type { Word } from "@/lib/media/transcribe";
import type { NativeLanguage } from "@/lib/subtitle-language";
import { dir, insideStorage } from "@/lib/storage";
import { dropCachesOf } from "@/lib/media/cache-owner";
import { cleanVoiceFile } from "@/lib/media/voice";

export type EditStatus = "draft" | "preparing" | "review" | "rendering" | "done" | "failed";

export type Edit = {
  id: string;
  title: string;
  status: EditStatus;
  format: "short" | "long" | null;
  /** What the edit makes, chosen first on New edit; null for edits made before the choice existed. */
  kind: EditKind | null;
  hospital: string | null;
  recording_id: string | null;
  speaker: Speaker;
  plan: Plan | null;
  plan_source: string | null;
  timeline: unknown;
  settings: Record<string, unknown>;
  progress: number;
  message: string | null;
  film_path: string | null;
  film_downloaded_at: string | null;
  /** Optional thumbnail image (both formats); embedded in the film as its cover. */
  thumbnail_path: string | null;
  created_at: string;
  updated_at: string;
};

export type Broll = {
  id: string;
  edit_id: string;
  slide: number;
  kind: "video" | "photo";
  path: string | null;
  source_url: string | null;
  original_name: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  settings: Record<string, unknown>;
};

export type Recording = {
  id: string;
  path: string | null;
  original_name: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  deleted_at: string | null;
  analysis?: { floor: number; speech: number; peak: number; loudness: number; pauses: { start: number; end: number }[]; others?: { start: number; end: number }[]; speakers?: { start: number; end: number; first?: number; last?: number }[] | null; speakersVersion?: number; native?: Partial<Record<NativeLanguage, Word[]>> } | null;
  /** The files it was joined from, in order; null for recordings joined before they were kept. */
  parts?: RecordingPart[] | null;
  /** Words spoken in the recording with their times (whisper.cpp); null until transcribed. */
  transcript?: { text: string; start: number; end: number; aligned?: boolean; translated?: boolean; lang?: NativeLanguage }[] | null;
};

/** One file of a recording, kept in storage/recording-parts (or the recording itself when it is one file). */
export type RecordingPart = { path: string; name: string; duration: number };

export type EditListItem = Pick<Edit, "id" | "title" | "status" | "format" | "kind" | "hospital" | "progress" | "message" | "updated_at" | "created_at" | "film_downloaded_at"> & {
  speaker_name: string | null;
  has_film: boolean;
  /** Seconds of the raw recording and of the edited film (before the end screen); null until known. */
  original_duration: number | null;
  final_duration: number | null;
};

export async function listEdits(opts: { q?: string; status?: string } = {}): Promise<EditListItem[]> {
  const q = opts.q?.trim() ? `%${opts.q.trim().toLowerCase()}%` : null;
  return (await db()).query<EditListItem>(
    `select e.id, e.title, e.status, e.format, e.kind, e.hospital, e.progress, e.message, e.updated_at, e.created_at, e.film_downloaded_at,
            e.speaker->>'name' as speaker_name, e.film_path is not null as has_film,
            r.duration as original_duration, (e.timeline->>'duration')::float8 as final_duration
       from edits e
       left join recordings r on r.id = e.recording_id
      where ($1::text is null or lower(e.title) like $1 or lower(coalesce(e.speaker->>'name', '')) like $1)
        and ($2::text is null or e.status = $2)
      order by e.updated_at desc`,
    [q, opts.status && opts.status !== "all" ? opts.status : null],
  );
}

export async function getEdit(id: string): Promise<(Edit & { brolls: Broll[]; recording: Recording | null }) | null> {
  const d = await db();
  const [edit] = await d.query<Edit>("select * from edits where id = $1", [id]);
  if (!edit) return null;
  const brolls = await d.query<Broll>("select * from brolls where edit_id = $1 order by slide", [id]);
  const [recording] = edit.recording_id
    ? await d.query<Recording>("select * from recordings where id = $1", [edit.recording_id])
    : [];
  // Fortis writes in British English: transcripts (whisper spells the American way) and planning text are shown and
  // rendered in British spelling.
  if (recording?.transcript) recording.transcript = britishWords(recording.transcript);
  return {
    ...edit,
    plan: edit.plan && britishPlan(edit.plan),
    speaker: edit.speaker && britishSpeaker(edit.speaker),
    brolls,
    recording: recording ?? null,
  };
}

export async function createEdit(input: {
  title: string;
  hospital: string | null;
  speaker: Speaker;
  plan: Plan | null;
  planSource: string | null;
  kind?: EditKind | null;
  settings?: Record<string, unknown>;
}): Promise<Edit> {
  const [edit] = await (await db()).query<Edit>(
    `insert into edits (title, hospital, speaker, plan, plan_source, settings, kind, status)
     values ($1, $2, $3::text::jsonb, $4::text::jsonb, $5, $6::text::jsonb, $7, 'preparing') returning *`,
    [input.title, input.hospital, json(input.speaker), json(input.plan), input.planSource, json(input.settings ?? {}), input.kind ?? null],
  );
  return edit;
}

const JSON_FIELDS = new Set(["speaker", "plan", "timeline", "settings"]);
const FIELDS = new Set([
  "title", "status", "format", "hospital", "recording_id", "speaker", "plan", "plan_source",
  "timeline", "settings", "progress", "message", "film_path", "film_downloaded_at", "thumbnail_path",
]);

export async function updateEdit(id: string, patch: Partial<Edit>): Promise<void> {
  const entries = Object.entries(patch).filter(([k, v]) => FIELDS.has(k) && v !== undefined);
  if (!entries.length) return;
  const sets = entries.map(([k], i) => (JSON_FIELDS.has(k) ? `${k} = $${i + 2}::text::jsonb` : `${k} = $${i + 2}`));
  await (await db()).query(
    `update edits set ${sets.join(", ")}, updated_at = now() where id = $1`,
    [id, ...entries.map(([k, v]) => (JSON_FIELDS.has(k) ? json(v) : v))],
  );
}

export async function createRecording(r: Omit<Recording, "id" | "deleted_at"> & { size_bytes: number; probe: unknown }): Promise<Recording> {
  const [rec] = await (await db()).query<Recording>(
    `insert into recordings (path, original_name, size_bytes, duration, width, height, fps, probe, parts)
     values ($1, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9::text::jsonb) returning *`,
    [r.path, r.original_name, r.size_bytes, r.duration, r.width, r.height, r.fps, json(r.probe), json(r.parts ?? null)],
  );
  return rec;
}

export async function upsertBroll(b: Omit<Broll, "id" | "settings"> & { settings?: Record<string, unknown> }): Promise<void> {
  await (await db()).query(
    `insert into brolls (edit_id, slide, kind, path, source_url, original_name, duration, width, height, settings)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text::jsonb)
     on conflict (edit_id, slide) do update set kind = excluded.kind, path = excluded.path,
       source_url = excluded.source_url, original_name = excluded.original_name, duration = excluded.duration,
       width = excluded.width, height = excluded.height, settings = excluded.settings`,
    [b.edit_id, b.slide, b.kind, b.path, b.source_url, b.original_name, b.duration, b.width, b.height, json(b.settings ?? {})],
  );
}

const removeFile = async (p: string | null) => {
  if (p && insideStorage(p)) await unlink(p).catch(() => {});
};

/**
 * Deletes a raw recording once no edit uses it any more (its last edit was deleted). Nothing else deletes
 * raw recordings: downloading a film keeps them. Returns true when the file was deleted.
 */
/** Deletes what the studio worked out from a recording that is going: see releaseRecording. */
export async function forgetRecording(rec: Pick<Recording, "id" | "path">): Promise<void> {
  if (!rec.path) return;
  await dropCachesOf(rec.path);
  const voice = await cleanVoiceFile(rec.path);
  if (voice) await rm(voice, { force: true });
  const tmp = await dir("tmp");
  for (const w of [`whisper-${rec.id}`, `whisper-gaps-${rec.id}`, `hinglish-${rec.id}`, `native-${rec.id}`]) await rm(path.join(tmp, w), { recursive: true, force: true });
}

export async function releaseRecording(recordingId: string): Promise<boolean> {
  const d = await db();
  const [{ users }] = await d.query<{ users: number }>("select count(*)::int as users from edits where recording_id = $1", [recordingId]);
  if (users > 0) return false;
  const [rec] = await d.query<Recording>("select * from recordings where id = $1 and deleted_at is null", [recordingId]);
  if (!rec) return false;
  // Everything worked out from it: cut-outs, face masks, its cleaned voice and transcription work files.
  await forgetRecording(rec);
  await removeFile(rec.path);
  // Its kept parts too (each once; a one-part recording is its own part).
  // (A part another recording is still made of, after its parts were rearranged, stays.)
  for (const p of new Set((rec.parts ?? []).map((x) => x.path))) {
    if (p === rec.path) continue;
    const [{ others }] = await d.query<{ others: number }>(
      "select count(*)::int as others from recordings where id <> $1 and deleted_at is null and parts is not null and exists (select 1 from jsonb_array_elements(parts) e where e->>'path' = $2)",
      [recordingId, p],
    );
    if (!others) await removeFile(p);
  }
  await d.query("update recordings set deleted_at = now(), path = null where id = $1", [recordingId]);
  return true;
}

/** Notes the first download of the film. The raw recording is kept. */
export async function markFilmDownloaded(id: string): Promise<void> {
  await (await db()).query("update edits set film_downloaded_at = coalesce(film_downloaded_at, now()) where id = $1", [id]);
}

export async function deleteEdit(id: string): Promise<void> {
  const edit = await getEdit(id);
  if (!edit) return;
  for (const b of edit.brolls) {
    await dropCachesOf(b.path);
    await removeFile(b.path);
  }
  await removeFile(edit.film_path);
  await removeFile(edit.thumbnail_path);
  // Myth vs Fact: the questions read aloud and the doctor's photo.
  const myth = (edit.settings as { myth?: { voice?: string | null; photo?: string | null } }).myth;
  await removeFile(myth?.voice ?? null);
  await removeFile(myth?.photo ?? null);
  // Ask the Expert: the question read aloud.
  await removeFile((edit.settings as { question?: { voice?: string | null } }).question?.voice ?? null);
  // The film's pieces kept for quicker renders.
  const tmp = await dir("tmp");
  await rm(path.join(tmp, "render-pieces", id), { recursive: true, force: true });
  // Its preview clip and any render or preview left half done.
  await rm(path.join(tmp, "previews", `${id}.mp4`), { force: true });
  for (const w of [`render-${id}`, `preview-${id}`]) await rm(path.join(tmp, w), { recursive: true, force: true });
  await (await db()).query("delete from edits where id = $1", [id]);
  if (edit.recording_id) await releaseRecording(edit.recording_id);
}
