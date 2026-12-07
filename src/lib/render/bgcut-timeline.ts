import type { Pause } from "@/lib/media/audio";
import type { Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { BGCUT, captionPhrases } from "./bgcut";
import { buildTimeline, toOutput, type Segment, type Timeline } from "./timeline";

/**
 * BG cut: the edit is worked out like a Short (cuts, tidying, b-roll from the planning document), then given its
 * own look: no on-screen text panels or title cards (word-by-word captions instead), the green name strip where a
 * Short's name plate would go, and the poster before the doctor when the edit has a thumbnail.
 */
export function bgcutTimeline(input: {
  plan: Plan;
  pauses: Pause[];
  duration: number;
  words: Word[] | null;
  poster: boolean;
  slidesWithMedia: number[];
  brollLength?: Record<number, number> | null;
  brollAt?: Record<number, { from: number; to: number }> | null;
  segments?: Segment[] | null;
  plateAt?: { from: number; to: number } | null;
  tidy?: boolean;
}): Timeline {
  const t = buildTimeline({ ...input, format: "short" });
  const strip = t.plate ? { start: t.plate.start, end: t.plate.end } : null;
  const out = (raw: number) => toOutput(t.segments, raw);
  const warnings = [...t.warnings];
  if (!input.words?.length) warnings.push("The recording has no transcript yet, so there are no captions.");
  if (!input.poster) warnings.push("No thumbnail: the film starts on the doctor. Add a thumbnail to open on it as the poster.");
  return {
    ...t,
    panels: [],
    titleCards: [],
    plate: null,
    strip,
    phrases: input.words?.length ? captionPhrases(input.words, t.segments, out) : [],
    myth: input.poster ? { cards: [{ kind: "poster", at: 0, length: BGCUT.poster }] } : undefined,
    warnings,
  };
}
