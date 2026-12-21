/** Finding typed words in a transcript, for Start and end (browser-safe). */
type Spoken = { text: string; start: number; end: number };

export type WordMatch = {
  /** Where the words start and end in the recording (seconds). */
  start: number;
  end: number;
  /** The words as said, with a few around them, to tell one place from another. */
  before: string;
  said: string;
  after: string;
};

const tokens = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/** Letters to change to turn one word into the other (small words only need exact ones). */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Nearly the same word: a typing slip or another ending ("appendics" / "appendix", "operation" / "operations"). */
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && distance(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1));

/**
 * Every place the typed words are said, in order. As typed first; when nowhere, words nearly the same are taken
 * (whisper's spelling of a medical word, a typing slip).
 */
export function findWords(words: Spoken[] | null | undefined, typed: string): WordMatch[] {
  const want = tokens(typed);
  if (!want.length || !words?.length) return [];
  const flat = words.flatMap((w, i) => tokens(w.text).map((t) => ({ t, i })));
  const search = (same: (a: string, b: string) => boolean) => {
    const out: WordMatch[] = [];
    for (let k = 0; k + want.length <= flat.length; k++) {
      if (!want.every((t, j) => same(t, flat[k + j].t))) continue;
      const a = flat[k].i, b = flat[k + want.length - 1].i;
      const text = (from: number, to: number) => words.slice(Math.max(0, from), Math.max(0, to)).map((w) => w.text.trim()).join(" ");
      out.push({ start: words[a].start, end: words[b].end, before: text(a - 3, a), said: text(a, b + 1), after: text(b + 1, b + 4) });
      k += want.length - 1;
    }
    return out;
  };
  const exact = search((a, b) => a === b);
  return exact.length ? exact : search(near);
}

/** Where a video starting at a word starts: a breath before it, never in the word before. */
export function startAt(words: Spoken[], m: WordMatch): number {
  const prev = Math.max(0, ...words.filter((w) => w.start < m.start - 0.001).map((w) => Math.min(w.end, m.start)));
  return Math.round(Math.max(prev, m.start - 0.1) * 100) / 100;
}
