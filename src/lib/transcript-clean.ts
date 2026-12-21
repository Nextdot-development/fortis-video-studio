import { british } from "@/lib/british";

/**
 * The transcript as it is shown on screen (captions, subtitles, the Transcript card): filler sounds taken out, a word
 * said twice in a row shown once, "i" as "I", a capital at the start of each sentence, British spelling. Each word
 * keeps its time, so captions stay in time with the voice. Done on this computer; the words are not rewritten.
 * Tidying the speech still works from the transcript as heard (it needs the fillers to cut them from the sound).
 */

/** Sounds, not words ("like", "so" and "you know" can be real words and stay). */
const FILLER = /^(u+m+|u+h+m*|e+r+m*|a+h+|h+m+|m+h*m+|h+u+h+)$/i;

const bare = (t: string) => t.toLowerCase().replace(/[^a-z0-9']/g, "");
const ENDS_SENTENCE = /[.!?।]["”’)]?$/;

type W = { text: string; start: number; end: number };

export function cleanWords<T extends W>(words: T[]): T[] {
  const out: T[] = [];
  for (const w of words) {
    const text = w.text.trim();
    if (!text) continue;
    // A filler goes; a full stop or question mark it ended a sentence with moves to the word before.
    if (FILLER.test(bare(text))) {
      const end = /[.!?]$/.test(text) ? text.slice(-1) : "";
      const prev = out.at(-1);
      if (end && prev && !ENDS_SENTENCE.test(prev.text)) out[out.length - 1] = { ...prev, text: prev.text.replace(/[,;:]$/, "") + end };
      continue;
    }
    // The same word twice in a row ("the the"): once, the second's punctuation kept.
    const prev = out.at(-1);
    if (prev && bare(prev.text) === bare(text) && !/[.!?,;:]$/.test(prev.text) && bare(text).length > 0) {
      out[out.length - 1] = { ...prev, text: prev.text.replace(/[A-Za-z0-9']+$/, "") + text, end: w.end };
      continue;
    }
    out.push({ ...w, text });
  }
  return out.map((w, i) => {
    let text = british(w.text);
    // "i", "i'm", "i've" … as I.
    text = text.replace(/^i(?=$|'|[.,!?;:])/, "I");
    // A capital at the start of a sentence.
    if (i === 0 || ENDS_SENTENCE.test(out[i - 1].text)) text = text.replace(/^([("“‘]?)([a-z])/, (_, q: string, c: string) => q + c.toUpperCase());
    return text === w.text ? w : { ...w, text };
  });
}
