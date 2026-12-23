/**
 * Where a Short's two lines split when the editor has not chosen (the word, counted from 0, the second line starts
 * from): the middle, or a semicolon within two words of it. Safe in the browser; the film uses the same rule.
 */
export function autoBreak(words: string[]): number {
  const mid = Math.ceil(words.length / 2);
  const punct = words.findIndex((w, i) => i < words.length - 1 && /;$/.test(w));
  return punct >= 0 && Math.abs(punct + 1 - mid) <= 2 ? punct + 1 : mid;
}

/** The word the second line starts from: the editor's choice while it still fits the text, else automatic. */
export function lineBreakOf(words: string[], breakAt?: number): number {
  return breakAt &&
    Number.isInteger(breakAt) &&
    breakAt > 0 &&
    breakAt < words.length
    ? breakAt
    : autoBreak(words);
}
