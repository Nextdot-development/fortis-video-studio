import { existsSync } from "node:fs";
import { open, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/mp4", ".webm": "video/webm",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac",
  ".ttf": "font/ttf", ".otf": "font/otf",
};

export const contentType = (file: string) => TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";

/** Read per pull: 1 MB. */
const CHUNK = 1 << 20;

/**
 * Bytes `start` … `end` of a file as a web stream, read only as the browser takes them. When the browser stops
 * (a page left while a video loads, a seek), the file is closed and nothing more is pushed. Node's
 * Readable.toWeb(createReadStream()) kept pushing into the closed stream and threw "Controller is already closed" as
 * an uncaught exception on every such stop, which could break the next page the editor opened.
 */
function fileStream(file: string, start: number, end: number, onComplete?: () => void): ReadableStream<Uint8Array> {
  let fh: FileHandle | null = null;
  let pos = start;
  let done = false;
  const finish = async () => {
    done = true;
    await fh?.close().catch(() => {});
    fh = null;
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (done) return;
      try {
        fh ??= await open(file, "r");
        const len = Math.min(CHUNK, end - pos + 1);
        const buf = len > 0 ? Buffer.alloc(len) : null;
        const { bytesRead } = buf ? await fh.read(buf, 0, len, pos) : { bytesRead: 0 };
        if (done) return; // stopped while reading
        if (!bytesRead || !buf) {
          await finish();
          controller.close();
          onComplete?.();
          return;
        }
        pos += bytesRead;
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
      } catch (err) {
        const stopped = done;
        await finish();
        if (!stopped) controller.error(err);
      }
    },
    async cancel() {
      await finish();
    },
  });
}

/** Streams a file with HTTP range support (so video and audio can seek in the browser). */
export async function streamFile(req: Request, file: string, opts: { download?: string; onComplete?: () => void } = {}): Promise<Response> {
  if (!existsSync(file)) return Response.json({ error: "Not found" }, { status: 404 });
  const { size } = await stat(file);
  const type = contentType(file);
  const disposition: Record<string, string> = opts.download ? { "content-disposition": `attachment; filename="${opts.download}"` } : {};
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  if (range && !opts.download) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(fileStream(file, start, end), {
      status: 206,
      headers: { "content-type": type, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "content-length": String(end - start + 1), "cache-control": "no-store" },
    });
  }
  return new Response(fileStream(file, 0, size - 1, opts.onComplete), {
    headers: { "content-type": type, "content-length": String(size), "accept-ranges": "bytes", "cache-control": "no-store", ...disposition },
  });
}
