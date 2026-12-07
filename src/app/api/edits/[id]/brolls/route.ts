import { getEdit } from "@/lib/edits";
import { prepareBroll, type FileRef } from "@/lib/prepare";
import { rebuildTimeline } from "@/lib/render";

/** Adds or replaces the b-roll for one slide: `{ slide, file: { upload, name } | { driveUrl } }`. */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/brolls">) {
  const { id } = await ctx.params;
  if (!(await getEdit(id))) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { slide?: number; file?: FileRef } | null;
  if (!body || !Number.isInteger(body.slide) || !body.file) return Response.json({ error: "Give a slide number and a file." }, { status: 400 });
  try {
    await prepareBroll(id, body.slide!, body.file);
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
