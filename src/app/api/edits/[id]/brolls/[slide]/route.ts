import { unlink } from "node:fs/promises";
import { db, json } from "@/lib/db";
import { getEdit } from "@/lib/edits";
import { rebuildTimeline } from "@/lib/render";
import { DEFAULT_BROLL_FRAME, readBrollAt, type BrollFrame } from "@/lib/render/settings";
import { insideStorage } from "@/lib/storage";
import { dropCachesOf } from "@/lib/media/cache-owner";

type Ctx = RouteContext<"/api/edits/[id]/brolls/[slide]">;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Saves size, position, zoom and focus for one slide's b-roll, and its times when set by hand. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, slide } = await ctx.params;
  const body = ((await req.json().catch(() => ({}))) as { settings?: Partial<BrollFrame> & { at?: unknown; hideFaces?: unknown } }).settings ?? {};
  const d = DEFAULT_BROLL_FRAME;
  const frame: BrollFrame = {
    scale: clamp(body.scale, 0.2, 1, d.scale),
    x: clamp(body.x, 0, 1, d.x),
    y: clamp(body.y, 0, 1, d.y),
    zoom: clamp(body.zoom, 1, 4, d.zoom),
    focusX: clamp(body.focusX, 0, 1, d.focusX),
    focusY: clamp(body.focusY, 0, 1, d.focusY),
  };
  const at = readBrollAt(body.at);
  const before = (await getEdit(id))?.brolls.find((b) => b.slide === Number(slide));
  const was = readBrollAt((before?.settings as { at?: unknown } | undefined)?.at);
  // Testimonial told by the doctor: whether faces in this b-roll are blurred (kept as it was when not sent).
  const prevBlur = (before?.settings as { hideFaces?: unknown } | undefined)?.hideFaces;
  const hideFaces = typeof body.hideFaces === "boolean" ? body.hideFaces : typeof prevBlur === "boolean" ? prevBlur : undefined;
  await (await db()).query("update brolls set settings = $3::text::jsonb where edit_id = $1 and slide = $2", [
    id,
    Number(slide),
    json({ ...frame, at, ...(hideFaces === undefined ? {} : { hideFaces }) }),
  ]);
  // New times move the b-roll in the timeline (and the text and name plate around it).
  if (JSON.stringify(at) !== JSON.stringify(was)) await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id, slide } = await ctx.params;
  const [row] = await (await db()).query<{ path: string | null }>("delete from brolls where edit_id = $1 and slide = $2 returning path", [id, Number(slide)]);
  if (row?.path && insideStorage(row.path)) {
    // Its face-blurred copy and masks go with it.
    await dropCachesOf(row.path);
    await unlink(row.path).catch(() => {});
  }
  await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}
