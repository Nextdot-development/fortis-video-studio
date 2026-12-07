import { getEdit } from "@/lib/edits";
import { streamFile } from "@/lib/http";
import { insideStorage } from "@/lib/storage";

/** The raw recording, for checking cuts in the browser. */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/raw">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!file || !insideStorage(file)) return Response.json({ error: "The raw recording is not available" }, { status: 404 });
  return streamFile(req, file);
}
