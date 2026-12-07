import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { cancelUpload, uploadErrorResponse, uploadStatus, writeChunk } from "@/lib/uploads";

type Ctx = RouteContext<"/api/uploads/[id]">;

/** How much of the upload the server has, so the browser can resume: `{ received, size }`. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const denied = requireSession(req);
  if (denied) return denied;
  try {
    return Response.json(await uploadStatus((await ctx.params).id));
  } catch (err) {
    return uploadErrorResponse(err);
  }
}

/** One chunk as raw bytes at `?offset=N`, streamed straight to disk. 409 with `received` if the offset is wrong. */
export async function PUT(req: NextRequest, ctx: Ctx) {
  const denied = requireSession(req);
  if (denied) return denied;
  try {
    const offset = Number(req.nextUrl.searchParams.get("offset"));
    return Response.json(await writeChunk((await ctx.params).id, offset, req.body));
  } catch (err) {
    return uploadErrorResponse(err);
  }
}

/** Cancels the upload and deletes what arrived. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const denied = requireSession(req);
  if (denied) return denied;
  try {
    await cancelUpload((await ctx.params).id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return uploadErrorResponse(err);
  }
}
