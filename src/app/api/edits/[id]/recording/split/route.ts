import { getEdit } from "@/lib/edits";
import { splitRecordingIntoParts } from "@/lib/prepare";

/** Splits an older recording back into the files it was joined from (in the background), so they can be rearranged. */
export async function POST(_req: Request, ctx: RouteContext<"/api/edits/[id]/recording/split">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.recording) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering" || edit.status === "preparing") return Response.json({ error: "Wait until the edit is ready, then split the recording." }, { status: 409 });
  try {
    await splitRecordingIntoParts(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
