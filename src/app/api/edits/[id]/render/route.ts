import { startRender } from "@/lib/render";

/** Approve: render the film now. */
export async function POST(_req: Request, ctx: RouteContext<"/api/edits/[id]/render">) {
  try {
    await startRender((await ctx.params).id);
    return Response.json({ ok: true }, { status: 202 });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
}
