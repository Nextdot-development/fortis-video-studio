import { getEdit } from "@/lib/edits";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { cleanVoice, keptVoice, MYTH_LIMITER_WORK_DB, questionPitchFilter, VOICE_TARGET_LUFS, voiceChain, voiceLevel, voiceTone } from "@/lib/media/voice";
import { withDefaults, type Sound } from "@/lib/render/settings";

const SECONDS = 15;

/**
 * About 15 s of the film's voice (from its first kept part), with the editor's unsaved sound settings from the
 * query, through the same filters and level as the render (no music). `original=1`: the recording as it is.
 * `question=1` (Myth vs Fact): the first questions of the question voice, at the `questionPitch` given.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/voice">) {
  const edit = await getEdit((await ctx.params).id);
  const rec = edit?.recording;
  if (!edit || !rec?.path) return Response.json({ error: "The raw recording is not available" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  if (q.get("question") === "1") {
    const voice = (edit.settings as { myth?: { voice?: string | null } }).myth?.voice;
    if (!voice) return Response.json({ error: "No question voice yet" }, { status: 404 });
    const cards = ((edit.timeline as { myth?: { cards?: { kind: string; voice?: { from: number; to: number } | null }[] } } | null)?.myth?.cards ?? []).flatMap((c) => (c.kind === "question" && c.voice ? [c.voice] : []));
    const from = cards[0]?.from ?? 0;
    const pitch = Number(q.get("questionPitch"));
    const wav = await ffmpegOutput(["-ss", from.toFixed(3), "-t", String(SECONDS), "-i", voice, "-vn", "-af", `aresample=48000,${questionPitchFilter(Number.isFinite(pitch) ? pitch : 0)}anull`, "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "-"]);
    return new Response(new Uint8Array(wav), { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  }
  const saved = withDefaults(edit.settings as never).sound;
  const numOr = (k: keyof Sound) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : (saved[k] as number));
  const snd = { ...saved, level: numOr("level"), enhance: numOr("enhance"), tone: numOr("tone"), pitch: numOr("pitch"), denoise: q.has("denoise") ? q.get("denoise") === "1" : saved.denoise };

  // The first SECONDS of the film's kept parts.
  const all = ((edit.timeline as { segments?: { from: number; to: number }[] } | null)?.segments ?? []).filter((s) => s.to > s.from);
  const kept: { from: number; to: number }[] = [];
  let left = SECONDS;
  for (const s of all.length ? all : [{ from: 0, to: rec.duration ?? SECONDS }]) {
    if (left <= 0) break;
    const to = Math.min(s.to, s.from + left);
    kept.push({ from: s.from, to });
    left -= to - s.from;
  }
  const keep = kept.map((s) => `between(t,${s.from.toFixed(3)},${s.to.toFixed(3)})`).join("+");
  const out = (file: string, chain: string) =>
    ffmpegOutput(["-i", file, "-vn", "-af", `aselect='${keep}',asetpts=N/SR/TB,aresample=48000,${chain}`, "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", "-"]);

  let wav: Buffer;
  if (q.get("original") === "1") {
    wav = await out(rec.path, "anull");
  } else {
    const clean = snd.denoise ? await (edit.kind === "myth-fact" ? keptVoice(rec.path) : cleanVoice(rec.path)) : null;
    const nf = Math.max(-80, Math.min(-20, Math.round(rec.analysis?.floor ?? -60)));
    const pre = (snd.denoise && !clean ? `afftdn=nr=12:nf=${nf},` : "") + voiceTone(snd);
    const file = clean ?? rec.path;
    const level = await voiceLevel(file, kept, VOICE_TARGET_LUFS[edit.format ?? "long"], snd.level, pre, edit.kind === "myth-fact" ? MYTH_LIMITER_WORK_DB : undefined);
    wav = await out(file, `${voiceChain(level.gain, pre)},alimiter=limit=0.841:attack=1:release=50:level=false`);
  }
  return new Response(new Uint8Array(wav), { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
}
