/**
 * The coloured words of a panel as typed in the editor, with or without commas (the user, 2026-12-22): "Malignancy,
 * Early Detection" and "Malignancy Early Detection" both give ["Malignancy", "Early Detection"]. Without commas the
 * words are joined back into the longest runs that stand together in the panel's text, so a phrase stays one
 * keyword; a word not in the text stays on its own. Safe in the browser.
 */
export function keywordsFrom(input: string, text: string): string[] {
  const out: string[] = [];
  for (const part of input.split(",")) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    if (inText(words, text)) {
      out.push(words.join(" "));
      continue;
    }
    for (let i = 0; i < words.length; ) {
      let j = words.length;
      while (j > i + 1 && !inText(words.slice(i, j), text)) j--;
      out.push(words.slice(i, j).join(" "));
      i = j;
    }
  }
  return [...new Set(out)];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether these words stand together, as whole words, in the text (any case). */
function inText(words: string[], text: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.map(escape).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu").test(text);
}
