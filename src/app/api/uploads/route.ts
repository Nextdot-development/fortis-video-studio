import { createWriteStream } from "node:fs";
import { rename, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { newPath } from "@/lib/storage";
import { startUpload, uploadErrorResponse } from "@/lib/uploads";

// Not covered by the proxy (it would cut bodies at 10 MB): every upload route checks the session itself.

/** Starts a resumable upload: `{ name, size, mime, kind }` → `{ uploadId, chunkSize, received }`. */
export async function POST(req: NextRequest) {
  const denied = requireSession(req);
  if (denied) return denied;
  try {
    return Response.json(await startUpload(await req.json()), { status: 201 });
  } catch (err) {
    return uploadErrorResponse(err);
  }
}

/** One-shot upload of a whole file as the raw body (kept for scripts; the app uses chunked uploads). */
export async function PUT(req: NextRequest) {
  const denied = requireSession(req);
  if (denied) return denied;
  if (!req.body) return Response.json({ error: "Empty upload" }, { status: 400 });
  const name = (req.nextUrl.searchParams.get("name") ?? "file").slice(0, 200);
  const dest = await newPath("uploads", name);
  const part = `${dest}.part`;
  try {
    await pipeline(Readable.fromWeb(req.body as never), createWriteStream(part));
    await rename(part, dest);
  } catch {
    await unlink(part).catch(() => {});
    return Response.json({ error: "Upload interrupted. Try again." }, { status: 400 });
  }
  return Response.json({ upload: path.basename(dest), name });
}
