import { getEdit } from "@/lib/edits";
import { semitones, voicePitch } from "@/lib/media/pitch";
import { QUESTION_PITCH_MAX } from "@/lib/media/voice";
import { withDefaults } from "@/lib/render/settings";

type Card = { kind: string; voice?: { from: number; to: number } | null };

/**
 * Myth vs Fact: how high the doctor and the question voice sit (median pitch, Hz), and the question voice's pitch
 * change that brings it to the doctor's (with the doctor's own pitch change), kept within ±6 semitones.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/edits/[id]/pitch">) {
  const edit = await getEdit((await ctx.params).id);
  const voice = (edit?.settings as { myth?: { voice?: string | null } } | undefined)?.myth?.voice;
  if (!edit?.recording?.path || !voice) return Response.json({ error: "Add the question voice first." }, { status: 404 });
  const timeline = edit.timeline as { segments?: { from: number; to: number }[]; myth?: { cards?: Card[] } } | null;
  const spoken = (timeline?.segments ?? []).filter((s) => s.to > s.from);
  const asked = (timeline?.myth?.cards ?? []).flatMap((c) => (c.kind === "question" && c.voice ? [c.voice] : []));
  const [doctor, question] = await Promise.all([
    voicePitch(edit.recording.path, spoken.length ? spoken : [{ from: 0, to: edit.recording.duration ?? 60 }]),
    voicePitch(voice, asked.length ? asked : [{ from: 0, to: 600 }]),
  ]);
  if (!doctor || !question) return Response.json({ error: "Not enough clear speech to measure the pitch." }, { status: 422 });
  // The doctor as heard in the film, with their own pitch change.
  const heard = doctor * 2 ** (withDefaults(edit.settings as never).sound.pitch / 12);
  const exact = semitones(question, heard);
  const match = Math.max(-QUESTION_PITCH_MAX, Math.min(QUESTION_PITCH_MAX, Math.round(exact * 2) / 2));
  return Response.json({ doctor: Math.round(heard), question: Math.round(question), match, reached: Math.abs(exact - match) <= 0.5 });
}
