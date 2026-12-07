import { unlink } from "node:fs/promises";
import { db, json } from "@/lib/db";
import { getEdit } from "@/lib/edits";
import { rebuildTimeline } from "@/lib/render";
import { DEFAULT_BROLL_FRAME, type BrollFrame } from "@/lib/render/settings";
import { insideStorage } from "@/lib/storage";

type Ctx = RouteContext<"/api/edits/[id]/brolls/[slide]">;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

type At = { from: number; to: number } | null;

/** Times set by hand (raw seconds), or null for the planned times. */
function readAt(v: unknown): At {
  const a = v as { from?: unknown; to?: unknown } | null;
  if (!a || typeof a.from !== "number" || typeof a.to !== "number" || !Number.isFinite(a.from) || !Number.isFinite(a.to)) return null;
  const from = Math.max(0, Math.round(a.from * 100) / 100);
  const to = Math.round(a.to * 100) / 100;
  return to - from >= 0.3 ? { from, to } : null;
}

/** Saves size, position, zoom and focus for one slide's b-roll, and its times when set by hand. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, slide } = await ctx.params;
  const body = ((await req.json().catch(() => ({}))) as { settings?: Partial<BrollFrame> & { at?: unknown } }).settings ?? {};
  const d = DEFAULT_BROLL_FRAME;
  const frame: BrollFrame = {
    scale: clamp(body.scale, 0.2, 1, d.scale),
    x: clamp(body.x, 0, 1, d.x),
    y: clamp(body.y, 0, 1, d.y),
    zoom: clamp(body.zoom, 1, 4, d.zoom),
    focusX: clamp(body.focusX, 0, 1, d.focusX),
    focusY: clamp(body.focusY, 0, 1, d.focusY),
  };
  const at = readAt(body.at);
  const before = (await getEdit(id))?.brolls.find((b) => b.slide === Number(slide));
  const was = readAt((before?.settings as { at?: unknown } | undefined)?.at);
  await (await db()).query("update brolls set settings = $3::text::jsonb where edit_id = $1 and slide = $2", [id, Number(slide), json({ ...frame, at })]);
  // New times move the b-roll in the timeline (and the text and name plate around it).
  if (JSON.stringify(at) !== JSON.stringify(was)) await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id, slide } = await ctx.params;
  const [row] = await (await db()).query<{ path: string | null }>("delete from brolls where edit_id = $1 and slide = $2 returning path", [id, Number(slide)]);
  if (row?.path && insideStorage(row.path)) await unlink(row.path).catch(() => {});
  await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}
