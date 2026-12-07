import type { Word } from "@/lib/media/transcribe";

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** How far from the planned time the spoken words are looked for (seconds). */
export const ALIGN_REACH = 4;

/**
 * When the panel's words are actually spoken: the start of the first transcript word where the panel's first words
 * are heard, near the planned time. Needs at least two of the panel's first three words in order (one stray word
 * between them is allowed), so a heading that only names the topic is left at its planned time. Null if not found.
 */
export function alignStart(words: Word[], text: string, planned: number): number | null {
  const want = norm(text).slice(0, 3);
  if (want.length < 2) return null;
  const spoken = words.map((w) => ({ ...w, tokens: norm(w.text) })).filter((w) => w.tokens.length);
  let best: { at: number; score: number; d: number } | null = null;
  for (let i = 0; i < spoken.length; i++) {
    const at = spoken[i].start;
    if (Math.abs(at - planned) > ALIGN_REACH) continue;
    if (!spoken[i].tokens.includes(want[0]) && !spoken[i].tokens.includes(want[1])) continue;
    // Walk the panel's first words through the next few spoken words, in order.
    let k = 0;
    let score = 0;
    for (let j = i; j < Math.min(spoken.length, i + want.length + 2) && k < want.length; j++) {
      const hit = want.slice(k).findIndex((t) => spoken[j].tokens.includes(t));
      if (hit === 0 || hit === 1) {
        score++;
        k += hit + 1;
      }
    }
    if (score < 2) continue;
    const d = Math.abs(at - planned);
    if (!best || score > best.score || (score === best.score && d < best.d)) best = { at, score, d };
  }
  return best ? best.at : null;
}
