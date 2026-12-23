import { readdir, rename as move, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import type { EditStatus, RecordingPart } from "@/lib/edits";
import { deleteEdit, forgetRecording, updateEdit } from "@/lib/edits";
import { dropCachesOf } from "@/lib/media/cache-owner";
import { STORAGE_DIR } from "@/lib/storage";

/**
 * The Uploads page: every file the studio keeps, by what it is, with the edits that use it, and deleting one (the file
 * and whatever points at it). Brand files (the Brand page) and the database are never listed or deleted here.
 */

export type Category = "recordings" | "broll" | "films" | "thumbnails" | "myth" | "unused" | "working";

export const CATEGORIES: { id: Category; label: string; description: string }[] = [
  { id: "recordings", label: "Raw recordings", description: "The doctor's recordings (and the files they were joined from). An edit without its recording cannot be changed or rendered again." },
  { id: "broll", label: "B-roll", description: "Clips and photos added to edits. Deleting one takes it out of its edit." },
  { id: "films", label: "Finished films", description: "Rendered films. Deleting one deletes its edit too, as deleting it on the Edits list does." },
  { id: "thumbnails", label: "Thumbnails", description: "Cover pictures of edits. Deleting one takes it off its edit." },
  { id: "myth", label: "Question voices and photos", description: "Question voices and doctors' photos. Deleting one takes it off its edit." },
  { id: "unused", label: "Not used by any edit", description: "Uploads that never became part of an edit, and files left behind. Nothing else changes when they are deleted." },
  { id: "working", label: "Working copies", description: "Cleaned voices, saved film pieces and other files the studio makes again when it needs them (the next render takes longer)." },
];

export type UsedBy = { id: string; title: string; what?: string };

export type StoredFile = {
  /** The file's path inside storage (forward slashes); what is sent back to delete it. */
  id: string;
  category: Category;
  name: string;
  size: number;
  modified: number;
  usedBy: UsedBy[];
  /** Why it cannot be deleted just now; null when it can. */
  blocked: string | null;
  /**
   * What renaming it changes: "name" the name the studio shows for it (recordings, b-roll), "edit" the title of the
   * edit it belongs to (films, thumbnails, Myth vs Fact files: their names come from it), "file" the file itself (an
   * unused upload); null when it cannot be renamed (working copies, unfinished or very recent uploads).
   */
  rename: "name" | "edit" | "file" | null;
};

/** Areas of storage this page looks at (never brand/, pgdata/ or anything else). */
const AREAS = ["recordings", "recording-parts", "broll", "films", "thumbnails", "myth", "uploads", "partial", "voice", "tmp"] as const;

type EditRow = { id: string; title: string; status: EditStatus; recording_id: string | null; film_path: string | null; thumbnail_path: string | null; settings: { myth?: { voice?: string | null; photo?: string | null }; question?: { voice?: string | null } } | null };
type RecRow = { id: string; path: string | null; original_name: string | null; parts: RecordingPart[] | null; size_bytes: number | null };
type BrollRow = { edit_id: string; slide: number; path: string | null; original_name: string | null };

const key = (p: string) => path.relative(STORAGE_DIR, path.resolve(p)).split(path.sep).join("/");
const busy = (s: EditStatus) => s === "preparing" || s === "rendering";

/** Size of a file, or of everything in a folder. */
async function sizeOf(p: string): Promise<{ size: number; modified: number }> {
  const s = await stat(p).catch(() => null);
  if (!s) return { size: 0, modified: 0 };
  if (!s.isDirectory()) return { size: s.size, modified: s.mtimeMs };
  let size = 0, modified = s.mtimeMs;
  for (const name of await readdir(p).catch(() => [] as string[])) {
    const x = await sizeOf(path.join(p, name));
    size += x.size;
    modified = Math.max(modified, x.modified);
  }
  return { size, modified };
}

/** Everything the database points at, by file. */
async function references() {
  const d = await db();
  const edits = await d.query<EditRow>("select id, title, status, recording_id, film_path, thumbnail_path, settings from edits");
  const recs = await d.query<RecRow>("select id, path, original_name, parts, size_bytes from recordings where deleted_at is null");
  const brolls = await d.query<BrollRow>("select edit_id, slide, path, original_name from brolls where path is not null");
  const byId = new Map(edits.map((e) => [e.id, e]));
  const usersOf = (recId: string) => edits.filter((e) => e.recording_id === recId);
  return { edits, recs, brolls, byId, usersOf };
}

/** Every file the page shows, by category. */
export async function listStoredFiles(): Promise<{ categories: (typeof CATEGORIES[number] & { files: StoredFile[]; size: number })[] }> {
  const { edits, recs, brolls, byId, usersOf } = await references();
  const files: StoredFile[] = [];
  const claimed = new Set<string>();
  const anyBusy = edits.some((e) => busy(e.status));
  const busyNote = (users: { status: EditStatus }[]) => (users.some((u) => busy(u.status)) ? "Its edit is being prepared or rendered. Try again when it has finished." : null);
  const add = async (p: string, f: Omit<StoredFile, "id" | "size" | "modified" | "rename"> & { rename?: StoredFile["rename"] }, extra: string[] = []) => {
    const all = [p, ...extra];
    let size = 0, modified = 0;
    for (const x of all) {
      const s = await sizeOf(x);
      size += s.size;
      modified = Math.max(modified, s.modified);
      claimed.add(key(x));
    }
    if (size === 0 && modified === 0) return;
    files.push({ id: key(p), size, modified, rename: null, ...f });
  };

  for (const r of recs) {
    if (!r.path) continue;
    const users = usersOf(r.id);
    const parts = [...new Set((r.parts ?? []).map((x) => x.path))].filter((x) => x !== r.path);
    await add(r.path, { category: "recordings", name: r.original_name || path.basename(r.path), usedBy: users.map((e) => ({ id: e.id, title: e.title })), blocked: busyNote(users), rename: "name" }, parts);
  }
  for (const b of brolls) {
    const e = byId.get(b.edit_id);
    await add(b.path!, { category: "broll", name: b.original_name || path.basename(b.path!), usedBy: e ? [{ id: e.id, title: e.title, what: `b-roll ${b.slide}` }] : [], blocked: e ? busyNote([e]) : null, rename: "name" });
  }
  for (const e of edits) {
    if (e.film_path) await add(e.film_path, { category: "films", name: `${e.title}.mp4`, usedBy: [{ id: e.id, title: e.title }], blocked: busyNote([e]), rename: "edit" });
    if (e.thumbnail_path) await add(e.thumbnail_path, { category: "thumbnails", name: `${e.title} thumbnail${path.extname(e.thumbnail_path)}`, usedBy: [{ id: e.id, title: e.title }], blocked: busyNote([e]), rename: "edit" });
    const m = e.settings?.myth;
    if (m?.voice) await add(m.voice, { category: "myth", name: `${e.title}: question voice`, usedBy: [{ id: e.id, title: e.title, what: "question voice" }], blocked: busyNote([e]), rename: "edit" }, [`${m.voice}.words.json`]);
    if (m?.photo) await add(m.photo, { category: "myth", name: `${e.title}: doctor's photo`, usedBy: [{ id: e.id, title: e.title, what: "doctor's photo" }], blocked: busyNote([e]), rename: "edit" });
    const asked = e.settings?.question?.voice;
    if (asked) await add(asked, { category: "myth", name: `${e.title}: question voice`, usedBy: [{ id: e.id, title: e.title, what: "question voice" }], blocked: busyNote([e]), rename: "edit" });
  }

  // Everything else in the areas: working copies (voice/, tmp/), or files nothing uses.
  for (const area of AREAS) {
    const dir = path.join(STORAGE_DIR, area);
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const p = path.join(dir, name);
      if (claimed.has(key(p))) continue;
      if (area === "voice" || area === "tmp") {
        // Saved film pieces: one entry per edit, named after it.
        if (area === "tmp" && name === "render-pieces") {
          for (const id of await readdir(p).catch(() => [] as string[])) {
            const e = byId.get(id);
            await add(path.join(p, id), { category: "working", name: `Saved film pieces: ${e?.title ?? "deleted edit"}`, usedBy: e ? [{ id: e.id, title: e.title }] : [], blocked: e && busy(e.status) ? busyNote([e]) : null });
          }
          continue;
        }
        const label = area === "voice" ? `Cleaned voice ${name.replace(/\.wav$/, "")}` : WORKING[name] ?? name;
        await add(p, { category: "working", name: label, usedBy: [], blocked: anyBusy ? "An edit is being prepared or rendered and may be using it. Try again when it has finished." : null });
        continue;
      }
      // Partial uploads come as a pair: the state and the data.
      if (area === "partial") {
        if (!name.endsWith(".json")) continue;
        const data = p.replace(/\.json$/, ".part");
        await add(p, { category: "unused", name: `Unfinished upload ${name.slice(0, 8)}`, usedBy: [], blocked: null }, [data]);
        continue;
      }
      const recent = (await sizeOf(p)).modified > Date.now() - 6 * 3600_000;
      await add(p, { category: "unused", name, usedBy: [], blocked: null, rename: recent ? null : "file" });
      if (recent) files.at(-1)!.name = `${name} (uploaded in the last few hours: it may be in a New edit being filled in)`;
    }
  }

  return {
    categories: CATEGORIES.map((c) => {
      const list = files.filter((f) => f.category === c.id).sort((a, b) => b.modified - a.modified);
      return { ...c, files: list, size: list.reduce((s, f) => s + f.size, 0) };
    }),
  };
}

/** What the studio's own working folders hold, in words. */
const WORKING: Record<string, string> = {
  "myth-cards": "Myth vs Fact cards",
  "part-cards": "\"Stay tuned for Part\" cards",
  faces: "Faces found for blurring",
  mattes: "BG cut cut-outs of the doctor",
  "blurred-brolls": "B-roll with faces blurred",
};

/**
 * Deletes a file the page listed, and takes it off whatever uses it (as removing it in the edit would). Checked
 * again here: only files the page lists now can be deleted, and not while their edit is being prepared or rendered.
 */
export async function deleteStoredFile(id: string): Promise<void> {
  const { failed } = await deleteStoredFiles([id]);
  if (failed.length) throw new Error(failed[0].error);
}

/**
 * Deletes several files; says which could not be deleted and why (the rest still go). Storage and the database are
 * looked at once for the whole group. Edits that lost a b-roll, thumbnail or Myth vs Fact file get their timeline
 * built again once each, afterwards, in the background: that loads the renderer, which the first time in development
 * is compiled first (over a minute), and nothing about deleting needs to wait for it.
 */
export async function deleteStoredFiles(ids: string[]): Promise<{ deleted: string[]; failed: { id: string; error: string }[] }> {
  const deleted: string[] = [];
  const failed: { id: string; error: string }[] = [];
  const { categories } = await listStoredFiles();
  const listed = new Map(categories.flatMap((c) => c.files).map((f) => [f.id, f]));
  const refs = await references();
  const gone = new Set<string>();
  const rebuild = new Set<string>();
  const editsGone = new Set<string>();
  // Films first: deleting one deletes its edit and the edit's other files, so those are done when their turn comes.
  const order = [...new Set(ids)].sort((a, b) => Number(listed.get(b)?.category === "films") - Number(listed.get(a)?.category === "films"));
  for (const id of order) {
    try {
      const file = listed.get(id);
      if (!file) throw new Error("That file is no longer here.");
      if (file.blocked) throw new Error(file.blocked);
      const owner = file.category === "working" || file.category === "recordings" ? null : file.usedBy[0]?.id;
      if (!(owner && editsGone.has(owner))) {
        const edit = await deleteOne(file, refs, gone);
        if (file.category === "films" && edit) editsGone.add(edit);
        else if (edit) rebuild.add(edit);
      }
      deleted.push(id);
    } catch (err) {
      failed.push({ id, error: (err as Error).message });
    }
  }
  for (const e of editsGone) rebuild.delete(e);
  if (rebuild.size) void rebuildLater([...rebuild]);
  return { deleted, failed };
}

/** Builds the edits' timelines again (their b-roll, thumbnail or question voice changed), one after another. */
async function rebuildLater(editIds: string[]) {
  try {
    const { rebuildTimeline } = await import("@/lib/render");
    for (const id of editIds) await rebuildTimeline(id).catch((err) => console.error(`Rebuilding the timeline of edit ${id} failed:`, err));
  } catch (err) {
    console.error("Rebuilding timelines after deleting files failed:", err);
  }
}

/**
 * Deletes one listed file and whatever points at it. `gone`: recordings already deleted in this group (their parts
 * no longer keep another recording's parts). Returns the edit whose timeline must be built again, if any.
 */
async function deleteOne(file: StoredFile, refs: Awaited<ReturnType<typeof references>>, gone: Set<string>): Promise<string | null> {
  const { recs, brolls, edits } = refs;
  const id = file.id;
  const abs = path.join(STORAGE_DIR, ...id.split("/"));
  const rel = path.relative(STORAGE_DIR, abs);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !AREAS.some((a) => rel.split(path.sep)[0] === a)) throw new Error("That file cannot be deleted here.");
  const d = await db();

  switch (file.category) {
    case "recordings": {
      const rec = recs.find((r) => r.path && key(r.path) === id)!;
      gone.add(rec.id);
      // What was worked out from it (cut-outs, face masks, cleaned voice) goes with it.
      await forgetRecording(rec);
      for (const p of new Set([rec.path!, ...(rec.parts ?? []).map((x) => x.path)])) {
        // A part another recording is still made of stays.
        const others = recs.some((o) => !gone.has(o.id) && (o.path === p || (o.parts ?? []).some((x) => x.path === p)));
        if (!others) await unlink(p).catch(() => {});
      }
      await d.query("update recordings set deleted_at = now(), path = null where id = $1", [rec.id]);
      return null;
    }
    case "broll": {
      const b = brolls.find((x) => key(x.path!) === id)!;
      await d.query("delete from brolls where edit_id = $1 and slide = $2", [b.edit_id, b.slide]);
      await dropCachesOf(abs);
      await unlink(abs).catch(() => {});
      return b.edit_id;
    }
    case "films": {
      // The film goes with its edit, as deleting the edit on the Edits list does (its b-roll, thumbnail, Myth vs Fact
      // files, and its raw recording unless another edit uses it).
      const e = edits.find((x) => x.film_path && key(x.film_path) === id)!;
      await deleteEdit(e.id);
      await unlink(abs).catch(() => {});
      return e.id;
    }
    case "thumbnails": {
      const e = edits.find((x) => x.thumbnail_path && key(x.thumbnail_path) === id)!;
      await updateEdit(e.id, { thumbnail_path: null });
      await unlink(abs).catch(() => {});
      return e.id;
    }
    case "myth": {
      // Read again: the edit's other Myth vs Fact file may have gone earlier in this group.
      const [e] = await d.query<EditRow>("select id, title, status, recording_id, film_path, thumbnail_path, settings from edits where id = $1", [file.usedBy[0].id]);
      // Ask the Expert's question voice: taken off its edit.
      if (e.settings?.question?.voice && key(e.settings.question.voice) === id) {
        const settings = { ...e.settings };
        delete settings.question;
        await updateEdit(e.id, { settings });
        await unlink(abs).catch(() => {});
        return e.id;
      }
      const myth = e.settings!.myth!;
      const which = myth.voice && key(myth.voice) === id ? "voice" : "photo";
      await updateEdit(e.id, { settings: { ...e.settings, myth: { ...myth, [which]: null } } });
      await unlink(abs).catch(() => {});
      if (which === "voice") await unlink(`${abs}.words.json`).catch(() => {});
      return e.id;
    }
    case "unused":
      if (abs.endsWith(".json") && rel.startsWith("partial")) await unlink(abs.replace(/\.json$/, ".part")).catch(() => {});
      await rm(abs, { recursive: true, force: true });
      return null;
    case "working":
      await rm(abs, { recursive: true, force: true });
      return null;
  }
}

/** What the studio may call a file: no folder separators or characters Windows refuses, at most 120 characters. */
function cleanName(name: string): string {
  const n = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 120);
  if (!n) throw new Error("Give a name.");
  return n;
}

/**
 * Renames a file the page lists (see StoredFile.rename): the name the studio shows for a recording or b-roll, the
 * title of the edit a film, thumbnail or Myth vs Fact file belongs to, or an unused upload's file itself (keeping its
 * extension). Returns the name it now has.
 */
export async function renameStoredFile(id: string, wanted: string): Promise<string> {
  const { categories } = await listStoredFiles();
  const file = categories.flatMap((c) => c.files).find((f) => f.id === id);
  if (!file) throw new Error("That file is no longer here.");
  if (!file.rename) throw new Error(file.category === "working" ? "Working copies cannot be renamed." : "This file cannot be renamed yet: it may be in a New edit being filled in.");
  const name = cleanName(wanted);
  const abs = path.join(STORAGE_DIR, ...id.split("/"));
  const d = await db();
  if (file.rename === "edit") {
    await updateEdit(file.usedBy[0].id, { title: name });
    return name;
  }
  if (file.rename === "name") {
    if (file.category === "recordings") await d.query("update recordings set original_name = $2 where path = $1 and deleted_at is null", [abs, name]);
    else await d.query("update brolls set original_name = $2 where path = $1", [abs, name]);
    return name;
  }
  // An unused upload: the file itself, in the same folder, with its own extension.
  const ext = path.extname(abs);
  const base = ext && name.toLowerCase().endsWith(ext.toLowerCase()) ? name.slice(0, -ext.length) : name;
  let target = path.join(path.dirname(abs), `${base}${ext}`);
  for (let i = 2; target !== abs && (await stat(target).catch(() => null)); i++) target = path.join(path.dirname(abs), `${base} (${i})${ext}`);
  if (target !== abs) await move(abs, target);
  return path.basename(target);
}
