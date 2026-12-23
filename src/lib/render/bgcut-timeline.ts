import type { Pause } from "@/lib/media/audio";
import { cleanWords } from "@/lib/transcript-clean";
import type { Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { placeZooms } from "./zooms";
import { BGCUT, captionPhrases, type CaptionPhrase } from "./bgcut";
import { buildTimeline, outsidePlate, toOutput, type Segment, type Timeline } from "./timeline";

/** The captions clear of the name plate: words said while it is up are not shown; a caption it meets keeps the part after it, else before it. */
function phrasesOutsidePlate(phrases: CaptionPhrase[], plate: Timeline["plate"]): CaptionPhrase[] {
  return phrases.flatMap((p) => {
    const left = outsidePlate({ start: p.words[0].start, end: p.end }, plate, 0.4);
    if (!left) return [];
    return [{ ...p, words: p.words.map((w) => ({ ...w, start: Math.max(w.start, left.start) })), end: left.end }];
  });
}

/** Where the film's speech jumps: the end of each kept part but the last (film seconds). */
const jumps = (segments: { from: number; to: number }[]) => {
  let at = 0;
  return segments.slice(0, -1).map((s) => (at += s.to - s.from));
};

/**
 * BG cut: the edit is worked out like a Short (cuts, tidying, b-roll from the planning document), then given its
 * own look: no on-screen text panels or title cards (word-by-word captions instead), the Shorts name plate, and the
 * poster before the doctor when the edit has a thumbnail.
 */
export function bgcutTimeline(input: {
  plan: Plan;
  pauses: Pause[];
  duration: number;
  words: Word[] | null;
  /** The same speech written in Hindi or Marathi, when it has been. */
  spoken?: Word[] | null;
  /** The captions' words when corrected by hand (settings.captions); else the transcript's. */
  captionWords?: Word[] | null;
  poster: boolean;
  slidesWithMedia: number[];
  brollLength?: Record<number, number> | null;
  brollAt?: Record<number, { from: number; to: number }> | null;
  segments?: Segment[] | null;
  plateAt?: { from: number; to: number } | null;
  tidy?: boolean;
  /** False: the doctor is never zoomed in on (the Framing tab's switch). */
  zooms?: boolean;
}): Timeline {
  // Lines without an end take it from when their words are said.
  const t = buildTimeline({ ...input, format: "short", endsFromWords: true });
  const out = (raw: number) => toOutput(t.segments, raw);
  const warnings = [...t.warnings];
  if (!input.words?.length) warnings.push("The recording has no transcript yet, so there are no captions.");
  if (!input.poster) warnings.push("No thumbnail: the film starts on the doctor. Add a thumbnail to open on it as the poster.");
  // What is said, in the film's seconds: the zooms come and go with the sentences.
  const said = (input.captionWords ?? input.words ?? []).filter((w) => t.segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to)).map((w) => ({ text: w.text, start: out(w.start), end: out(w.end) }));
  return {
    ...t,
    zooms: input.zooms === false ? [] : placeZooms(said, t.brolls, t.duration, jumps(t.segments)),
    panels: [],
    titleCards: [],
    // Captions read cleanly (cleanWords): no filler sounds, "I", capitals, British spelling.
    phrases: (input.captionWords ?? input.words)?.length ? phrasesOutsidePlate(captionPhrases(cleanWords((input.captionWords ?? input.words)!), t.segments, out), t.plate) : [],
    myth: input.poster ? { cards: [{ kind: "poster", at: 0, length: BGCUT.poster }] } : undefined,
    warnings,
  };
}
