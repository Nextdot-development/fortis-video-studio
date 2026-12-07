import { getEdit } from "@/lib/edits";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { averageStats, enhanceFrom, type PictureStats } from "@/lib/render/enhance";
import { CANVAS, framingChain, withDefaults } from "@/lib/render/settings";

const KEYS: Record<string, keyof PictureStats> = { YAVG: "yavg", YLOW: "ylow", YHIGH: "yhigh", SATAVG: "satavg", UAVG: "uavg", VAVG: "vavg" };

/**
 * Suggested colour settings for the doctor's shot: five moments of the recording, framed as in the film, measured
 * in the centre of the frame (where the doctor sits), then turned into gentle slider values.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/edits/[id]/enhance">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!edit || !file) return Response.json({ error: "Enhance needs the raw recording, which is not available." }, { status: 404 });
  const { w, h } = CANVAS[edit.format ?? "long"];
  const framing = withDefaults(edit.settings as never).framing;
  const duration = edit.recording?.duration ?? 10;
  const frames: PictureStats[] = [];
  for (const f of [0.15, 0.3, 0.5, 0.7, 0.85]) {
    const out = await ffmpegOutput([
      "-ss", (duration * f).toFixed(2), "-i", file, "-frames:v", "1",
      "-vf", `${framingChain(framing, Math.round(w / 4), Math.round(h / 4))},crop=iw*0.5:ih*0.45:iw*0.25:ih*0.3,signalstats,metadata=print:file=-`,
      "-f", "null", "-",
    ]).catch(() => null);
    if (!out) continue;
    const stats: Partial<PictureStats> = {};
    for (const m of out.toString().matchAll(/lavfi\.signalstats\.(\w+)=([\d.]+)/g)) {
      const key = KEYS[m[1]];
      if (key && stats[key] === undefined) stats[key] = Number(m[2]);
    }
    if (Object.keys(stats).length === 6) frames.push(stats as PictureStats);
  }
  if (!frames.length) return Response.json({ error: "The recording could not be measured. Try again." }, { status: 500 });
  return Response.json({ colour: enhanceFrom(averageStats(frames)) });
}
