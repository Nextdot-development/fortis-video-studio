import type { Plan } from "@/lib/plan/types";

/**
 * Ask the Expert (reference: youtube.com/shorts/BzHFqOcCPG8, 2026-12-22): a normal Short that opens on its question. A
 * second voice (uploaded, e.g. ElevenLabs) asks it while the doctor sits and listens; the question is the two-line
 * heading over that shot; then the doctor answers. The planning sheet marks the question's row "Voiceover to be used";
 * its time is the shot of the doctor listening. In the reference the voice starts 0.2 s in and the doctor 0.4 s after it
 * ends.
 */
export const QUESTION = { lead: 0.2, tail: 0.45, min: 2 };

/** The question voice's speech, in seconds of its file (silence before and after left out). */
export type QuestionVoice = { from: number; to: number };

/**
 * The question's shot in the recording (raw seconds) and where the answer starts. `block`: the question's row. With a
 * voice, the shot is as long as the voice needs (from the row's start; from its end backwards when the voice is longer
 * than the row); without one, the row's own times.
 */
export type QuestionSpan = { block: number; from: number; to: number; answer: number };

export function questionSpan(plan: Plan, voice: QuestionVoice | null, duration: number): QuestionSpan | null {
  if (!plan.blocks.length) return null;
  // The row marked for the voice; without a mark, the first row (the film opens on its question).
  const marked = plan.blocks.findIndex((b) => b.voiceover);
  const block = marked >= 0 ? marked : 0;
  const b = plan.blocks[block];
  const next = plan.blocks.slice(block + 1).find((n) => n.from > b.from)?.from;
  const planned = Math.min(duration, b.to ?? next ?? b.from + QUESTION.min);
  const length = Math.max(QUESTION.min, voice ? voice.to - voice.from + QUESTION.lead + QUESTION.tail : planned - b.from);
  const round = (t: number) => Math.round(t * 1000) / 1000;
  if (b.from + length <= planned || !voice) return { block, from: round(b.from), to: round(Math.min(duration, b.from + length)), answer: round(Math.max(planned, b.from + length)) };
  return { block, from: round(Math.max(0, planned - length)), to: round(planned), answer: round(planned) };
}

/** What an Ask the Expert edit keeps in its settings: the question voice's file and where its speech is. */
export type AskSettings = { voice: string | null; speech: QuestionVoice | null };

export function askSettings(settings: unknown): AskSettings {
  const q = (settings as { question?: { voice?: unknown; from?: unknown; to?: unknown } } | null)?.question;
  const voice = typeof q?.voice === "string" ? q.voice : null;
  const ok = voice && typeof q?.from === "number" && typeof q?.to === "number" && q.to > q.from;
  return { voice, speech: ok ? { from: q.from as number, to: q.to as number } : null };
}
