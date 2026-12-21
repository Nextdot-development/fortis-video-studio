import type { Word } from "@/lib/media/transcribe";

/** Finding a thank-you in what is said, in English, Hindi or Marathi (2026-12-16). Safe in the browser. */
type Pause = { start: number; end: number };

const THANKS = /^(thanks|thankyou|dhanyavaa?d|dhanyawaa?d|shukriya|धन्यवाद|शुक्रिया|आभार|आभारी|थैंक्स|थैंक्यू|थँक्यू)$/;
const THANK = /^(thank|थैंक|थँक|थॅंक)$/;
const YOU = /^(you|यू|यु)$/;
const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{M}]/gu, "");

/** Where the thank-you that ends with word `i` starts (its first word's index), or −1 when none ends there. */
function thanksFrom(words: { text: string }[], i: number): number {
  const w = bare(words[i].text);
  if (THANKS.test(w)) return i;
  return YOU.test(w) && i > 0 && THANK.test(bare(words[i - 1].text)) ? i - 1 : -1;
}

const inside = (t: number, pauses: Pause[]) => pauses.some((p) => t > p.start + 0.1 && t < p.end - 0.1);

/** The index of the last word of the last thank-you among `words`, or −1. Whisper also writes one for silence: not those. */
export function lastThanks(words: Word[], pauses: Pause[] = []): number {
  for (let i = words.length - 1; i >= 0; i--) {
    const from = thanksFrom(words, i);
    if (from >= 0 && !inside(words[from].start, pauses)) return i;
  }
  return -1;
}

/**
 * A thank-you's words given the time it is really said. Whisper lets the last word before a silence run on over it: a
 * "you." said until 106.35 s lasted to 109.4 s, so it was neither shown nor found, and the film went on (2026-12-16).
 */
export function settleThanks<T extends { text: string; start: number; end: number }>(words: T[], pauses: Pause[]): T[] {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  let out = words;
  for (let i = 0; i < words.length; i++) {
    const from = thanksFrom(words, i);
    if (from < 0 || inside(words[from].start, pauses)) continue;
    const quiet = pauses.find((p) => p.end - p.start >= 0.3 && p.start >= words[from].start + 0.15 && p.start < words[i].end - 0.05);
    if (!quiet) continue;
    if (out === words) out = [...words];
    const end = quiet.start;
    if (from === i) out[i] = { ...words[i], end: r(end) };
    else {
      // "Thank" keeps the first half of the time when "you" was put after the sound.
      const start = words[i].start < end - 0.05 ? words[i].start : (words[from].start + end) / 2;
      out[from] = { ...words[from], end: r(Math.min(words[from].end, start)) };
      out[i] = { ...words[i], start: r(start), end: r(end) };
    }
  }
  return out;
}
