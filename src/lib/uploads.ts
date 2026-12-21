import { createWriteStream } from "node:fs";
import { open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import opentype from "opentype.js";
import { config } from "@/lib/config";
import { dir, newPath, partialPaths } from "@/lib/storage";

/**
 * Resumable uploads: the browser sends a file in chunks of raw bytes, each written straight to disk at its
 * offset, so memory stays flat whatever the file size, and a dropped connection continues where it stopped.
 */

/** `canva`: a Canva download, a zip of one file per page (media/canva.ts); the only kind a zip may be. */
export type UploadKind = "recording" | "broll" | "thumbnail" | "logo" | "end-screen" | "font" | "file" | "canva";
export type UploadState = { id: string; name: string; mime: string; kind: UploadKind; size: number; received: number; createdAt: number };

export class UploadError extends Error {
  constructor(message: string, readonly status: number, readonly received?: number) {
    super(message);
  }
}

export function uploadErrorResponse(err: unknown): Response {
  if (err instanceof UploadError) {
    return Response.json({ error: err.message, ...(err.received !== undefined ? { received: err.received } : {}) }, { status: err.status });
  }
  console.error("upload failed", err);
  return Response.json({ error: "The upload failed on the server." }, { status: 500 });
}

const KINDS: UploadKind[] = ["recording", "broll", "thumbnail", "logo", "end-screen", "font", "file", "canva"];
const ZIP_EXT = /\.zip$/i;
const FONT_EXT = /\.(ttf|otf)$/i;
const MEDIA_EXT = /\.(mp4|mov|m4v|mkv|avi|mxf|mts|m2ts|webm|wav|mp3|m4a|aac|jpe?g|png|webp|gif|heic|avif|bmp)$/i;

/** Video, audio and images by type; fonts by .ttf/.otf; cameras' odd formats by extension when the type is unknown. */
export function allowedFile(name: string, mime: string): boolean {
  if (FONT_EXT.test(name)) return true;
  if (/^(video|audio|image)\//.test(mime)) return true;
  return (!mime || mime === "application/octet-stream") && MEDIA_EXT.test(name);
}

async function readState(id: string): Promise<UploadState> {
  const { state } = await partialPaths(id).catch(() => {
    throw new UploadError("Unknown upload", 400);
  });
  try {
    return JSON.parse(await readFile(state, "utf8"));
  } catch {
    throw new UploadError("This upload was not found or has expired. Start it again.", 404);
  }
}

async function saveState(s: UploadState) {
  const { state } = await partialPaths(s.id);
  await writeFile(`${state}.tmp`, JSON.stringify(s));
  await rename(`${state}.tmp`, state);
}

export async function startUpload(input: { name?: unknown; size?: unknown; mime?: unknown; kind?: unknown }) {
  const name = path.basename(String(input.name ?? "")).slice(0, 200);
  const mime = String(input.mime ?? "");
  const size = Number(input.size);
  const kind = (KINDS.includes(input.kind as UploadKind) ? input.kind : FONT_EXT.test(name) ? "font" : "file") as UploadKind;
  if (!name) throw new UploadError("The file needs a name.", 400);
  if (!Number.isSafeInteger(size) || size <= 0) throw new UploadError("The file is empty.", 400);
  if (size > config.maxUploadBytes) {
    throw new UploadError(`The file is larger than the ${Math.round(config.maxUploadBytes / 1024 ** 3)} GB limit.`, 413);
  }
  if (kind === "canva") {
    if (!ZIP_EXT.test(name)) throw new UploadError("Choose the zip Canva downloads (MP4 video, “Download pages as separate files” ticked).", 415);
  } else if (!allowedFile(name, mime)) throw new UploadError("Only video, audio, image and font (.ttf/.otf) files can be uploaded.", 415);
  if (kind === "font" && !FONT_EXT.test(name)) throw new UploadError("Fonts must be .ttf or .otf.", 415);
  const id = randomUUID();
  const { data } = await partialPaths(id);
  await writeFile(data, "");
  await saveState({ id, name, mime, kind, size, received: 0, createdAt: Date.now() });
  return { uploadId: id, chunkSize: config.uploadChunkBytes, received: 0 };
}

export async function uploadStatus(id: string) {
  const s = await readState(id);
  return { received: s.received, size: s.size };
}

const writing = new Set<string>();

/** Writes one chunk at `offset`. The offset must equal what the server already has (409 otherwise). */
export async function writeChunk(id: string, offset: number, body: ReadableStream<Uint8Array> | Readable | null) {
  const s = await readState(id);
  if (!Number.isSafeInteger(offset) || offset !== s.received) {
    throw new UploadError(`Expected offset ${s.received}.`, 409, s.received);
  }
  if (!body) throw new UploadError("Empty chunk.", 400);
  if (writing.has(id)) throw new UploadError("A chunk is already being written.", 409, s.received);
  writing.add(id);
  const { data } = await partialPaths(id);
  let count = 0;
  const limit = Math.min(config.maxChunkBytes, s.size - offset);
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      count += chunk.length;
      done(count > limit ? new UploadError(`A chunk may hold at most ${limit} bytes here.`, 413) : null, chunk);
    },
  });
  let failure: unknown = null;
  try {
    const source = body instanceof Readable ? body : Readable.fromWeb(body as never);
    await pipeline(source, counter, createWriteStream(data, { flags: "r+", start: offset }));
  } catch (err) {
    failure = err;
  } finally {
    // What really reached the disk counts, even if the connection dropped half way.
    const onDisk = Math.min((await stat(data)).size, s.size, offset + count);
    if (failure instanceof UploadError) {
      const fh = await open(data, "r+");
      await fh.truncate(offset);
      await fh.close();
    } else {
      s.received = Math.max(offset, onDisk);
      await saveState(s);
    }
    writing.delete(id);
  }
  if (failure) throw failure instanceof UploadError ? failure : new UploadError("The connection dropped during this chunk.", 400, s.received);
  return { received: s.received };
}

/** Finishes an upload: moves the file into uploads/ under a new id, the same way a one-shot upload is stored. */
export async function completeUpload(id: string): Promise<{ upload: string; name: string }> {
  const s = await readState(id);
  if (s.received !== s.size) throw new UploadError(`Only ${s.received} of ${s.size} bytes have arrived.`, 409, s.received);
  const paths = await partialPaths(id);
  if (s.kind === "font") {
    try {
      const buf = await readFile(paths.data);
      opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    } catch {
      await cancelUpload(id);
      throw new UploadError("That font file could not be read.", 415);
    }
  }
  const dest = await newPath("uploads", s.name);
  await rename(paths.data, dest);
  await rm(paths.state, { force: true });
  return { upload: path.basename(dest), name: s.name };
}

export async function cancelUpload(id: string) {
  const { state, data } = await partialPaths(id).catch(() => {
    throw new UploadError("Unknown upload", 400);
  });
  await Promise.all([rm(state, { force: true }), rm(data, { force: true }), rm(`${state}.tmp`, { force: true })]);
}

/** Deletes unfinished uploads older than the limit (run when the app starts). Returns how many. */
export async function cleanupPartials(maxAgeMs = config.partialMaxAgeMs, now = Date.now()): Promise<number> {
  // Every chunk touches the files, so an upload still in progress always looks fresh.
  const d = await dir("partial");
  let removed = 0;
  for (const f of await readdir(d)) {
    const file = path.join(d, f);
    const info = await stat(file).catch(() => null);
    if (!info || now - info.mtimeMs <= maxAgeMs) continue;
    await rm(file, { force: true });
    if (f.endsWith(".part")) removed++;
  }
  return removed;
}
