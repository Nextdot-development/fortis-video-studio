import { existsSync } from "node:fs";
import { streamFile } from "@/lib/http";
import { makePreview, previewFile } from "@/lib/preview";

/** The latest preview of the edit, to play. */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/preview">) {
  const file = await previewFile((await ctx.params).id);
  if (!existsSync(file)) return Response.json({ error: "No preview yet" }, { status: 404 });
  return streamFile(req, file);
}

/** Makes a preview round a moment: `{ raw }` (seconds of the recording) or `{ film }` (seconds of the film). */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/preview">) {
  const body = (await req.json().catch(() => null)) as { raw?: unknown; film?: unknown } | null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  const at = { raw: num(body?.raw), film: num(body?.film) };
  if (at.raw === undefined && at.film === undefined) return Response.json({ error: "Say which moment to preview." }, { status: 400 });
  try {
    return Response.json(await makePreview((await ctx.params).id, at));
  } catch (err) {
    return Response.json({ error: (err as Error).message.slice(0, 400) }, { status: 409 });
  }
}
