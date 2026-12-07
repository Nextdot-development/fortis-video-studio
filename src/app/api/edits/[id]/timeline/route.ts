import { getEdit, updateEdit } from "@/lib/edits";
import { defaultTimeline } from "@/lib/render";

/** Rebuilds the timeline from the plan, pauses and current b-roll (discards manual changes). */
export async function POST(_req: Request, ctx: RouteContext<"/api/edits/[id]/timeline">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const timeline = await defaultTimeline(edit);
    await updateEdit(id, { timeline });
    return Response.json({ timeline });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
}
