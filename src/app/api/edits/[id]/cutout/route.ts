import { getEdit } from "@/lib/edits";
import { cutoutPng, MATTE, matteAvailable } from "@/lib/media/matte";
import { framingChain, withDefaults } from "@/lib/render/settings";

/**
 * The doctor cut out of one frame of the recording (`t`, recording seconds), framed as in the film, on a clear
 * background: the BG cut b-roll preview shows it in front of the picture, so the b-roll can be placed around the doctor.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/cutout">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!edit || !file) return Response.json({ error: "The raw recording is not available" }, { status: 404 });
  if (!matteAvailable()) return Response.json({ error: "The background-removal model is not installed" }, { status: 404 });
  const t = Math.max(0, Math.min(Number(new URL(req.url).searchParams.get("t") ?? 1), (edit.recording?.duration ?? 2) - 0.1));
  const framing = withDefaults(edit.settings as never).framing;
  try {
    const png = await cutoutPng(file, t, `${framingChain(framing, MATTE.w, MATTE.h)},format=rgb24`);
    return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 500 });
  }
}
