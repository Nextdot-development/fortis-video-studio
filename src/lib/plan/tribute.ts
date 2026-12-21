import { findHospital } from "@/lib/brand/hospitals";
import type { DocContent } from "./types";

/**
 * A Guard of Honour planning document (2026-12-16): the tribute written as paragraphs, with a "Raw file" link above and the
 * hospital's name below, no times. Its sentences become the lines on screen, long ones parted where a reader would pause.
 */
const clean = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
const ENDS = /[.!?।…]["”’)]*$/;
/** Links, headings and notes to the editor, never part of the tribute. */
const NOT_TEXT = /^(https?:\/\/\S+|(?:the\s+)?raw\s*(?:files?|videos?|footage|recordings?|links?)?|footage|clips?|links?|music|reference(?:\s+video)?|(?:planning\s+)?(?:script|content|copy|text|ost|on-?screen text)|guards?\s+of\s+hono(?:u)?rs?(?:\s+video)?(?:\s+\d+)?)\s*[:\-–—]?$/i;
const LABELLED_LINK = /^[^:/]{1,40}?\s*[:\-–—]?\s*https?:\/\/\S+$/i;
/** The hospital's name on its own, as a signature. */
const signature = (t: string) => !ENDS.test(t) && t.split(" ").length <= 9 && (!!findHospital(t) || /\bfortis\b/i.test(t)) && !/\b(we|our|at|to|is|are)\b/i.test(t);

/** The longest line that reads well in the box (two rows of about 60 letters hold more, but look crowded). */
const MOST = 96;
const LEAST = 18;
/** Short sentences standing together ("A life that inspired hope. A legacy that lives on.") stay on one screen. */
const SHORT = 45;

/** What a break before word `i` costs: nothing where a new thought starts, much in the middle of one. */
function breakCost(words: string[], i: number): number {
  const before = words[i - 1], word = words[i].toLowerCase().replace(/[^a-z']/g, "");
  const comma = /[,;:–—]$/.test(before);
  // Never after "the", "of" and the like, nor inside a name.
  if (/^(a|an|the|of|to|for|and|or|our|their|his|her|in|with|this|that|whose)$/i.test(before) || (/^[A-Z]/.test(words[i]) && /^[A-Z]/.test(before))) return 80;
  if (/^(but|whose|who|which|while|because|so|as|when|where)$/.test(word)) return comma ? 0 : 4;
  if (comma && /^(we|our|they|it|he|she|this|may)$/.test(word)) return 2;
  if (word === "that") return 14;
  if (/^(bow|express|stand|pray|and)$/.test(word)) return comma ? 16 : 12;
  if (/^(for|in|with|to|from|during|by|through|beyond)$/.test(word)) return comma ? 14 : 18;
  if (comma) return 22;
  return 40;
}

/** A sentence in as few pieces as fit, about as long as each other, parted at its natural pauses. */
export function partSentence(sentence: string, most = MOST): string[] {
  const words = sentence.split(" ");
  if (sentence.length <= most || words.length < 4) return [sentence];
  const at: number[] = [0];
  for (const w of words) at.push(at.at(-1)! + w.length + 1);
  const length = (a: number, b: number) => at[b] - at[a] - 1;
  for (let n = Math.ceil(sentence.length / most); n <= 8; n++) {
    const ideal = sentence.length / n;
    type Best = { cost: number; cuts: number[] } | null;
    const memo = new Map<string, Best>();
    const best = (from: number, left: number): Best => {
      const key = `${from}:${left}`;
      if (memo.has(key)) return memo.get(key)!;
      let out: Best = null;
      const even = (b: number) => ((length(from, b) - ideal) / ideal) ** 2 * 30;
      if (left === 1) {
        const l = length(from, words.length);
        out = l <= most && l >= LEAST ? { cost: even(words.length), cuts: [] } : null;
      } else
        for (let b = from + 1; b < words.length; b++) {
          const l = length(from, b);
          if (l > most) break;
          if (l < LEAST) continue;
          const rest = best(b, left - 1);
          const cost = rest && rest.cost + breakCost(words, b) + even(b);
          if (cost !== null && (!out || cost < out.cost)) out = { cost, cuts: [b, ...rest!.cuts] };
        }
      memo.set(key, out);
      return out;
    };
    const found = best(0, n);
    if (found) return [0, ...found.cuts].map((a, i) => words.slice(a, found.cuts[i]).join(" "));
  }
  return [sentence];
}

/** The lines of tribute in a document, in order; empty when it has no running text. */
export function tributeLines(doc: DocContent): string[] {
  const labels = new Set(doc.links.map((l) => clean(l.label).toLowerCase()));
  const rows = doc.lines.map((l) => clean(l.cells.map((c) => c.map((r) => r.text).join("")).join(" "))).filter(Boolean);
  const paragraphs: string[] = [];
  let open = false;
  for (const t of rows) {
    if (labels.has(t.toLowerCase()) || NOT_TEXT.test(t) || LABELLED_LINK.test(t) || signature(t)) {
      open = false;
      continue;
    }
    // A PDF gives a paragraph row by row: a row that stops in mid-sentence goes on in the next.
    const last = paragraphs.at(-1);
    if (open && last && !ENDS.test(last) && (/^\p{Ll}/u.test(t) || last.length > 70)) paragraphs[paragraphs.length - 1] = `${last} ${t}`;
    else paragraphs.push(t);
    open = true;
  }
  return paragraphs.flatMap((p) => {
    const sentences = p.match(/.+?[.!?।…]+["”’)]*(?=\s+["“‘(]?[\p{Lu}\p{Lo}]|$)|.+$/gu)?.map((s) => s.trim()).filter(Boolean) ?? [p];
    const out: string[] = [];
    let joinable = false;
    for (const s of sentences) {
      const last = out.at(-1);
      if (last && joinable && s.length <= SHORT && `${last} ${s}`.length <= MOST) out[out.length - 1] = `${last} ${s}`;
      else out.push(...partSentence(s));
      joinable = s.length <= SHORT;
    }
    return out;
  });
}
