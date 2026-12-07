import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/mp4", ".webm": "video/webm",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac",
  ".ttf": "font/ttf", ".otf": "font/otf",
};

export const contentType = (file: string) => TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";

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
    return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
      status: 206,
      headers: { "content-type": type, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "content-length": String(end - start + 1), "cache-control": "no-store" },
    });
  }
  const stream = createReadStream(file);
  if (opts.onComplete) stream.on("end", opts.onComplete);
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: { "content-type": type, "content-length": String(size), "accept-ranges": "bytes", "cache-control": "no-store", ...disposition },
  });
}
