import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { completeUpload, uploadErrorResponse } from "@/lib/uploads";

/** Finishes the upload once every byte has arrived: `{ upload, name }`, as a one-shot upload returns. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/complete">) {
  const denied = requireSession(req);
  if (denied) return denied;
  try {
    return Response.json(await completeUpload((await ctx.params).id));
  } catch (err) {
    return uploadErrorResponse(err);
  }
}
