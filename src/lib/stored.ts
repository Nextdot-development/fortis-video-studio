import { copyFile, link, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { dir, newPath, STORAGE_DIR } from "@/lib/storage";
import { STORED, type ReusableFile } from "@/lib/stored-files";

/**
 * Files already in the studio, used again in an edit ("From Uploads", the user, 2026-12-21): recordings and b-roll of
 * other edits, and uploads no edit uses. A file taken is linked, not copied (no extra space), so each edit has its own:
 * deleting one never takes it from the other.
 */

const AREAS = ["recordings", "recording-parts", "broll", "uploads"];
const VIDEO = /\.(mp4|mov|m4v|mkv|avi|mxf|mts|m2ts|webm)$/i;
const PICTURE = /\.(jpe?g|png|webp|gif|heic|avif|bmp)$/i;

const idOf = (p: string) => path.relative(STORAGE_DIR, path.resolve(p)).split(path.sep).join("/");

/** The file with this id, only ever one in the areas above. */
export async function storedPath(id: string): Promise<string> {
  const p = path.resolve(STORAGE_DIR, ...id.split("/"));
  const [area, name, ...more] = path.relative(STORAGE_DIR, p).split(path.sep);
  if (!AREAS.includes(area) || !name || more.length) throw new Error("Unknown file");
  const s = await stat(p).catch(() => null);
  if (!s?.isFile()) throw new Error("That file is no longer in Uploads. Choose another.");
  return p;
}

/** An upload that is a stored file ("stored:broll/…"): linked into storage/uploads under a new name, as if uploaded. */
export async function takeStored(upload: string): Promise<string> {
  const from = await storedPath(upload.slice(STORED.length));
  const to = await newPath("uploads", from);
  // Where a link cannot be made (another disk), a copy.
  await link(from, to).catch(() => copyFile(from, to));
  return to;
}

type Row = { path: string; name: string | null; used: string | null; duration: number | null; kind?: string };

/** Files that can be the recording (videos), or b-roll (videos and photos), newest first; the same file once. */
export async function reusableFiles(what: "recording" | "broll"): Promise<ReusableFile[]> {
  const d = await db();
  const rows: Row[] =
    what === "recording"
      ? await d.query<Row>("select r.path, r.original_name as name, r.duration, (select string_agg(e.title, ', ') from edits e where e.recording_id = r.id) as used from recordings r where r.path is not null and r.deleted_at is null")
      : await d.query<Row>("select b.path, b.original_name as name, b.duration, b.kind, e.title as used from brolls b join edits e on e.id = b.edit_id where b.path is not null");
  const known = new Set((await d.query<{ path: string }>("select path from recordings where path is not null union select path from brolls where path is not null")).map((r) => idOf(r.path)));
  const uploads = await dir("uploads");
  for (const name of await readdir(uploads)) {
    const p = path.join(uploads, name);
    if (known.has(idOf(p)) || !(VIDEO.test(name) || (what === "broll" && PICTURE.test(name)))) continue;
    rows.push({ path: p, name: null, used: null, duration: null, kind: PICTURE.test(name) ? "photo" : "video" });
  }
  const files: ReusableFile[] = [];
  for (const r of rows) {
    const s = await stat(r.path).catch(() => null);
    const id = idOf(r.path);
    if (!s?.size || !AREAS.includes(id.split("/")[0])) continue;
    files.push({
      id,
      name: r.name || `${r.kind === "photo" ? "Picture" : "Video"} not used yet${path.extname(r.path)}`,
      size: s.size,
      modified: s.mtimeMs,
      usedIn: r.used,
      duration: r.duration,
      photo: r.kind === "photo",
    });
  }
  files.sort((a, b) => b.modified - a.modified);
  // The same clip in several edits (or a Canva download added twice) has the same number of bytes.
  const seen = new Map<number, ReusableFile>();
  for (const f of files) {
    const same = seen.get(f.size);
    if (!same) seen.set(f.size, f);
    else if (!same.usedIn && f.usedIn) seen.set(f.size, f);
  }
  return files.filter((f) => seen.get(f.size) === f);
}

/** A small picture of a stored file, to tell it by (JPEG). */
export async function storedFrame(id: string): Promise<Buffer> {
  const p = await storedPath(id);
  const frame = (at: string[]) => ffmpegOutput([...at, "-i", p, "-an", "-frames:v", "1", "-vf", "scale=240:240:force_original_aspect_ratio=decrease,format=yuvj420p", "-f", "image2pipe", "-vcodec", "mjpeg", "-"]);
  // A second in (the first frame is often dark); a picture or a very short clip has nothing there.
  const later = await frame(["-ss", "1"]).catch(() => Buffer.alloc(0));
  return later.length ? later : frame([]);
}
