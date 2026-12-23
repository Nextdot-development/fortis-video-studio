import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { getEdit } from "@/lib/edits";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { gradientRaster, shortTextRaster, subtitlePages, subtitleRaster } from "@/lib/render/layouts";
import { CANVAS, framingChain, lutyuv, smoothChain, withDefaults } from "@/lib/render/settings";
import { dir } from "@/lib/storage";

/**
 * One panel's text drawn exactly as the film draws it (same layout code, size and colours), over a frame of the
 * doctor at the panel's time, framed and graded like the film. Half size, JPEG.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/text-preview">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!edit || !file || !edit.format) return Response.json({ error: "The preview needs the raw recording." }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const text = (q.get("text") ?? "").slice(0, 400);
  const size = Number(q.get("size") ?? 1) || 1;
  const keywords = (q.get("keywords") ?? "").split("|").map((k) => k.trim()).filter(Boolean);
  const breakAt = Number(q.get("break") ?? 0) || undefined;
  const t = Math.max(0, Math.min(Number(q.get("t") ?? 1), (edit.recording?.duration ?? 2) - 0.1));
  const { w: W, h: H } = CANVAS[edit.format];
  const settings = withDefaults(edit.settings as never);
  const grade = [lutyuv(settings.colour), smoothChain(settings.colour)].filter(Boolean).join(",");

  const layers =
    edit.format === "short"
      ? [gradientRaster(W, H), ...(text ? [shortTextRaster(text, size, keywords, (edit.settings as { textColours?: string } | null)?.textColours === "keywords" ? "keywords" : "lines", breakAt)] : [])]
      : text
        ? [subtitleRaster(subtitlePages(text, size)[0] ?? [], keywords, size)]
        : [];
  const work = path.join(await dir("tmp"), `text-preview-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  try {
    const inputs: string[] = ["-ss", t.toFixed(2), "-i", file];
    const chain: string[] = [`[0:v]${framingChain(settings.framing, W, H)},format=yuv420p${grade ? `,${grade}` : ""}[b0]`];
    for (const [i, r] of layers.entries()) {
      const png = path.join(work, `l${i}.png`);
      await writeFile(png, r.png);
      inputs.push("-i", png);
      chain.push(`[b${i}][${i + 1}:v]overlay=${r.left}:${r.top}[b${i + 1}]`);
    }
    chain.push(`[b${layers.length}]scale=${W / 2}:${H / 2}[out]`);
    const jpg = await ffmpegOutput([...inputs, "-filter_complex", chain.join(";"), "-map", "[out]", "-frames:v", "1", "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "-"]);
    return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
