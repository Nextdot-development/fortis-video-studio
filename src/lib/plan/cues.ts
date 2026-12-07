import type { Plan } from "./types";

/** Lower-case words of a text, without punctuation. */
export const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** Words too common to time a picture to or to pick a clip by. */
export const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "is", "are", "your", "my", "our", "its", "this", "that", "these", "with", "for"]);

/** The telling words of a text: "Heart Disorders" → heart, disorders. */
export const keyWords = (s: string) => tokens(s).filter((t) => !STOP.has(t) && !/^\d+$/.test(t));

/** Same word, singular or plural ("disorder" / "disorders"). */
export const sameWord = (a: string, b: string) => a === b || a.replace(/s$/, "") === b.replace(/s$/, "");

/**
 * The things a row's text lists, in order: "three disorders: Obesity, Diabetes, and Heart Disorders" →
 * Obesity / Diabetes / Heart Disorders. Read from after a colon when there is one, split at commas, "and", "&".
 */
export function listedItems(text: string): string[] {
  const tail = text.includes(":") ? text.slice(text.lastIndexOf(":") + 1) : text;
  return tail
    .split(/,|;|&|\band\b|\bor\b/i)
    .map((s) => s.replace(/[.!?]+$/, "").trim())
    .filter((s) => keyWords(s).length);
}

/**
 * What each slide shows, in the planning document's words: its own label ("Slide 4 (glucose meter)"), else the
 * thing its row lists in its place ("Slide 1,2,3" with "Obesity, Diabetes, and Heart Disorders" → Obesity /
 * Diabetes / Heart Disorders). Slides with neither are left out.
 */
export function slideCues(plan: Pick<Plan, "blocks">): Map<number, string> {
  const out = new Map<number, string>();
  for (const b of plan.blocks) {
    const slides = b.slides.filter((s) => !out.has(s.number));
    const items = listedItems(b.text);
    slides.forEach((s, k) => {
      const cue = s.label ?? (slides.length > 1 && items.length >= slides.length ? items[items.length - slides.length + k] : null);
      if (cue) out.set(s.number, cue);
    });
  }
  return out;
}
