import { getEdit } from "@/lib/edits";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { CANVAS, COLOUR_KEYS, framingChain, lutyuv, smoothChain, withDefaults, type Colour, type Framing } from "@/lib/render/settings";

/** One frame of the raw recording, framed and graded exactly as the render will (same filters), at half size (full size with ?full=1, for a close look). */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/frame">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!edit || !file) return Response.json({ error: "The raw recording is not available" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const colour: Colour = withDefaults({
    colour: Object.fromEntries(COLOUR_KEYS.map((k) => [k, Number(q.get(k) ?? 0)])),
  }).colour;
  // Framing from the query (the editor's unsaved sliders), else the edit's saved framing.
  const saved = withDefaults(edit.settings as never).framing;
  const framing: Framing = Object.fromEntries((["zoom", "x", "y"] as const).map((k) => [k, q.has(k) ? Number(q.get(k)) : saved[k]])) as Framing;
  const { w, h } = CANVAS[edit.format ?? "long"];
  const scale = q.get("full") === "1" ? 1 : 0.5;
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const grade = [lutyuv(colour), smoothChain(colour, scale)].filter(Boolean).join(",");
  const t = Math.max(0, Math.min(Number(q.get("t") ?? 1), (edit.recording?.duration ?? 2) - 0.1));
  const jpg = await ffmpegOutput([
    "-ss", String(t), "-i", file, "-frames:v", "1",
    "-vf", `${framingChain(framing, W, H)},format=yuv420p${grade ? `,${grade}` : ""}`,
    "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "-",
  ]);
  return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
}
