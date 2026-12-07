import type { Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { STOP, listedItems, sameWord, tokens } from "@/lib/plan/cues";
import { alignStart } from "./align";

export { listedItems };

/** A slide's b-roll timed to the doctor's words: recording seconds, and the words it was timed to (if any). */
export type SpokenSlot = { from: number; to: number; cue: string | null };

/** Shortest a b-roll timed to speech is on screen; later ones in the same row wait if needed. */
export const SPOKEN_MIN = 1.5;
/** A b-roll appears a moment before its word, so the picture is there as the word is heard. */
const LEAD = 0.15;
/** How long the last b-roll of a row stays at least, past the row's end. */
const LAST_MIN = 2;

/** When a cue ("Heart Disorders") is said, at or after `after` and before `until`: its first telling word. */
function cueTime(words: Word[], cue: string, after: number, until: number): number | null {
  const want = tokens(cue).filter((t) => !STOP.has(t));
  if (!want.length) return null;
  for (const w of words) {
    if (w.start < after || w.start > until) continue;
    const got = tokens(w.text);
    // Plural or singular, as whisper writes it ("disorder" / "disorders").
    if (got.some((g) => sameWord(g, want[0]))) return w.start;
  }
  return null;
}

/**
 * Times for slides the planning document gives no times of their own, from when the doctor actually says the
 * words: a slide with a label is shown when its label is said; slides that share a row whose text lists as many
 * things are shown as each thing is said (Slide 1,2,3 with "Obesity, Diabetes, and Heart Disorders"); others
 * share the time the row is spoken, one after another. Slides that cannot be placed this way are left out (they
 * keep the planning document's row times).
 */
export function spokenSlots(plan: Plan, words: Word[] | null | undefined): Map<number, SpokenSlot> {
  const out = new Map<number, SpokenSlot>();
  if (!words?.length) return out;
  const taken = new Set<number>();
  let floor = 0;
  plan.blocks.forEach((b, bi) => {
    const slides = b.slides.filter((s) => s.from === null && !taken.has(s.number));
    if (!slides.length) return;
    slides.forEach((s) => taken.add(s.number));
    // When this row is spoken: its first words found near the planned time, until the next row starts.
    const start = alignStart(words, b.text, b.from) ?? b.from;
    const next = plan.blocks[bi + 1];
    const planEnd = b.to ?? b.from + 5;
    // The row may be said a little earlier or later than planned: the whole window moves with it.
    const shift = start - b.from;
    // Never past the moment the next row is actually said: its words belong to its own slides.
    const nextSaid = next ? (alignStart(words, next.text, next.from) ?? next.from) : Infinity;
    const end = Math.min(Math.max(start + 1, (next ? Math.min(next.from, planEnd + 2) : planEnd + 2) + Math.max(0, shift)), Math.max(start + 1, nextSaid));
    const spokenEnd = Math.max(start + 1, ...words.filter((w) => w.start >= start && w.end <= end).map((w) => w.end));

    const items = listedItems(b.text);
    const cues: (string | null)[] = slides.map((s, k) => s.label ?? (items.length >= slides.length ? items[items.length - slides.length + k] : null));
    let after = start - 0.5;
    const starts: (number | null)[] = cues.map((cue) => {
      if (!cue) return null;
      const t = cueTime(words, cue, after, end);
      if (t !== null) after = t;
      return t;
    });
    const heard = starts.map((t) => t !== null);
    // Slides without a word of their own share what is left of the row, in order.
    if (!heard.some(Boolean)) {
      const part = (spokenEnd - start) / slides.length;
      slides.forEach((_, k) => (starts[k] = start + k * part));
    } else {
      for (let k = 0; k < slides.length; k++) {
        if (starts[k] !== null) continue;
        const prev = k > 0 ? starts[k - 1]! : start;
        const nextKnown = starts.slice(k + 1).find((t) => t !== null) ?? spokenEnd;
        starts[k] = prev + (nextKnown - prev) / 2;
      }
    }
    // In order, each on screen long enough; a slide shows a moment before its word.
    // The planning document's order is kept: never before the slides of an earlier row.
    const at = starts.map((t) => Math.max(0, floor, t! - LEAD));
    for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + SPOKEN_MIN);
    floor = at[at.length - 1] + SPOKEN_MIN;
    slides.forEach((s, k) => {
      const to = k + 1 < at.length ? at[k + 1] : Math.max(spokenEnd, at[k] + LAST_MIN);
      const round = (v: number) => Math.round(v * 100) / 100;
      out.set(s.number, { from: round(at[k]), to: round(to), cue: heard[k] ? cues[k] : null });
    });
  });
  return out;
}
