import { db, json } from "@/lib/db";
import { getEdit } from "@/lib/edits";
import { readBrollAt } from "@/lib/render/settings";
import { prepareBroll, type FileRef } from "@/lib/prepare";
import { rebuildTimeline } from "@/lib/render";

/**
 * Adds or replaces the b-roll for one slide: `{ slide, file: { upload, name } | { driveUrl }, at? }`. `at` (raw seconds)
 * times it by hand: how b-roll is added to a BG cut made without a planning document (no slide to place it by).
 */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/brolls">) {
  const { id } = await ctx.params;
  if (!(await getEdit(id))) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { slide?: number; file?: FileRef; at?: unknown; hideFaces?: unknown } | null;
  if (!body || !Number.isInteger(body.slide) || !body.file) return Response.json({ error: "Give a slide number and a file." }, { status: 400 });
  try {
    await prepareBroll(id, body.slide!, body.file);
    // Kept from before a replacement: times set by hand, and whether faces are blurred (testimonial told by the doctor).
    const at = readBrollAt(body.at);
    const keep = { ...(at ? { at } : {}), ...(typeof body.hideFaces === "boolean" ? { hideFaces: body.hideFaces } : {}) };
    if (Object.keys(keep).length) await (await db()).query("update brolls set settings = coalesce(settings, '{}'::jsonb) || $3::text::jsonb where edit_id = $1 and slide = $2", [id, body.slide, json(keep)]);
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
