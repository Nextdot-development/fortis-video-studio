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

/**
 * When a line's words are said, start to end, near the planned time: its first words found as alignStart finds them,
 * then its last words (at least two of its last three, in order) within the time the line takes to say (about 0.6 s
 * a word, plus a little). The end is where the last of them finishes. Null if either end is not found.
 */
export function alignSpan(words: Word[], text: string, planned: number): { start: number; end: number } | null {
  const start = alignStart(words, text, planned);
  if (start === null) return null;
  const all = norm(text);
  const want = all.slice(-3);
  if (want.length < 2) return null;
  const spoken = words.map((w) => ({ ...w, tokens: norm(w.text) })).filter((w) => w.tokens.length && w.start >= start - 0.01);
  const reach = start + all.length * 0.6 + 2;
  let end: number | null = null;
  for (let i = 0; i < spoken.length && spoken[i].start <= reach; i++) {
    let k = 0;
    let score = 0;
    let last = -1;
    for (let j = i; j < Math.min(spoken.length, i + want.length + 2) && k < want.length; j++) {
      const hit = want.slice(k).findIndex((t) => spoken[j].tokens.includes(t));
      if (hit === 0 || hit === 1) {
        score++;
        k += hit + 1;
        last = j;
      }
    }
    // The first place the line's last words are all heard.
    if (score >= 2 && k === want.length) {
      end = spoken[last].end;
      break;
    }
  }
  return end !== null && end > start ? { start, end } : null;
}

const HEADING_STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "be", "your", "you", "with", "it", "its", "can", "may", "do", "does", "not", "no", "at", "by", "as", "from", "this", "that", "what", "how", "why"]);
/** Same word allowing another ending ("donor" / "donors", "medically" / "medical"). */
const like = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4) && Math.abs(a.length - b.length) <= 3);

/** Words a new point starts with ("or it can be a sign of…", "So we should not…"). */
const OPENERS = new Set(["or", "but", "so", "when", "if", "because", "either", "also", "then", "sometimes"]);
/** How far back from a heading's word its point is looked for, and how far from the guess it may be (seconds). */
const WEAK = { back: 3, reach: 5 };

/**
 * A heading not said in its own words, placed by the few of them that are heard (2026-12-21: "Blood In Urine May Indicate
 * Malignancy" for "or it can be a sign of underlying malignancy" was guessed 5 s late). Any telling word of it said between
 * `lo` and `hi` counts; its point starts at the pause, punctuation or opening word before it. Of those, the one nearest
 * the guess. Null when none of its words is said there.
 */
export function weakHeading(words: Word[], text: string, guess: number, lo: number, hi: number): { at: number; end: number } | null {
  const want = norm(text).filter((t) => t.length >= 4 && !HEADING_STOP.has(t));
  let best: { at: number; end: number } | null = null;
  words.forEach((w, i) => {
    if (w.start < lo || w.start >= hi || !norm(w.text).some((s) => want.some((t) => like(t, s)))) return;
    let k = i;
    while (k > 0 && !OPENERS.has(norm(words[k].text)[0] ?? "")) {
      const prev = words[k - 1];
      if (/[,.;:?!]$/.test(prev.text.trim()) || words[k].start - prev.end >= 0.5 || prev.start < lo || w.start - prev.start > WEAK.back) break;
      k--;
    }
    const at = words[k].start;
    if (Math.abs(at - guess) <= WEAK.reach && (best === null || Math.abs(at - guess) < Math.abs(best.at - guess))) {
      // Said by the end of its sentence, a pause, or where the next point is said; at most 4 s on.
      let e = i;
      while (e + 1 < words.length && !/[.?!]$/.test(words[e].text.trim()) && words[e + 1].start - words[e].end < 0.6 && words[e + 1].start < hi && words[e + 1].end - w.end < 4) e++;
      best = { at, end: words[e].end };
    }
  });
  return best;
}

/** How far before / after its planned time a heading's words are looked for when all headings are placed together. */
export const HEADINGS_REACH = { before: 8, after: 8 };
/** Least share of a heading's (weighted) words that must be heard for a match. */
const HEADINGS_MIN = 0.3;

/**
 * Every Shorts heading at once, in order (2026-12-11): when its words are said. Headings are the editor's own words,
 * often a paraphrase (or of a talk in Hindi, transcribed in English), so one heading alone is matched weakly; matched
 * together they must follow each other, which keeps a weak match from jumping onto another heading's point. Each
 * heading looks from HEADINGS_REACH.before before its planned time to HEADINGS_REACH.after after it; a match is the
 * spoken words (a word most headings share counting little) from the first of them, at least HEADINGS_MIN of the
 * heading's weight. The order with the most matched weight, then the least distance from the planned times, wins.
 * Null for a heading with no match (it keeps its planned time).
 */
export function alignHeadings(words: Word[], headings: { text: string; planned: number }[]): ({ at: number; end: number; said: number } | null)[] {
  const content = (s: string) => [...new Set(norm(s).filter((t) => t.length >= 3 && !HEADING_STOP.has(t)))];
  const all = headings.map((h) => content(h.text));
  const spoken = words.map((w) => ({ ...w, tokens: norm(w.text) })).filter((w) => w.tokens.length);
  type Cand = { i: number; last: number; at: number; score: number; reach: number };
  const cands = headings.map((h, k) => {
    const want = all[k];
    if (!want.length) return [] as Cand[];
    const weight = new Map(want.map((t) => [t, 1 / Math.max(1, all.filter((o) => o.some((x) => like(x, t))).length)]));
    const total = [...weight.values()].reduce((a, b) => a + b, 0);
    const strongest = Math.max(...weight.values());
    // A match must include one of the heading's distinctive words, or it counts for half ("Eagle Syndrome Can Be
    // Treated": "so this is Eagle syndrome", said just before about something else, is not it).
    const strongWords = new Set(want.filter((t) => weight.get(t)! > strongest / 2 + 1e-9 || weight.get(t) === strongest));
    // Said close together: within about a second a word of the heading (at least 3 s) from the first of them; a word
    // said later in that time counts a little less (down to half), so a tight cluster beats a scattered one.
    const reach = Math.max(3, want.length);
    const out: Cand[] = [];
    for (let i = 0; i < spoken.length; i++) {
      const at = spoken[i].start;
      if (at < h.planned - HEADINGS_REACH.before || at > h.planned + HEADINGS_REACH.after) continue;
      if (!want.some((t) => spoken[i].tokens.some((s) => like(t, s)))) continue;
      const found = new Map<string, number>();
      let last = i;
      for (let j = i; j < spoken.length && spoken[j].start <= at + reach; j++)
        for (const t of want)
          if (!found.has(t) && spoken[j].tokens.some((s) => like(t, s))) {
            found.set(t, 1 - 0.5 * ((spoken[j].start - at) / reach));
            last = j;
          }
      const score = ([...found].reduce((a, [t, near]) => a + weight.get(t)! * near, 0) / total) * ([...found.keys()].some((t) => strongWords.has(t)) ? 1 : 0.5);
      // One word can be enough when it is long and this heading's own ("Surgery Can Shorten the Elongated Bone": "surgery").
      const oneWord = found.size === 1 && [...found.keys()].every((t) => t.length >= 6 && weight.get(t) === strongest && strongest === 1);
      if (score >= HEADINGS_MIN && (want.length === 1 || found.size >= 2 || oneWord)) out.push({ i, last, at, score, reach });
    }
    return out;
  });
  // Best increasing choice: each heading a candidate after the previous chosen one, or none.
  type Pick = { score: number; dist: number; at: number; path: (number | null)[] };
  let states: Pick[] = [{ score: 0, dist: 0, at: -Infinity, path: [] }];
  for (const [k, h] of headings.entries()) {
    const next: Pick[] = [];
    for (const s of states) {
      next.push({ ...s, path: [...s.path, null] });
      for (const c of cands[k]) if (c.at > s.at + 0.5) next.push({ score: s.score + c.score, dist: s.dist + Math.abs(c.at - h.planned), at: c.at, path: [...s.path, c.at] });
    }
    // Keep the best few per last time, so the search stays small.
    next.sort((a, b) => b.score - a.score || a.dist - b.dist);
    const kept = new Map<number, Pick>();
    for (const p of next) {
      const key = Math.round(p.at * 10);
      if (!kept.has(key)) kept.set(key, p);
    }
    states = [...kept.values()].slice(0, 400);
  }
  states.sort((a, b) => b.score - a.score || a.dist - b.dist);
  const path = states[0].path;
  const ends = (i: number) => /[.?!]$/.test(spoken[i].text);
  return path.map((at, k) => {
    if (at === null) return null;
    const chosen = cands[k].find((c) => c.at === at)!;
    const prev = path.slice(0, k).reduce<number>((m, x) => (x === null ? m : x), -Infinity);
    // The start of the point: an earlier match of the same heading in the same sentence, its words reaching the one
    // chosen ("mood, emotional well-being, concentration, memory and behaviour": from "mood", not "memory").
    // Not back into the words of the heading before ("Exercise regularly, get good sleep…" then "Get regular health
    // check-ups", 2026-12-21: the second began at "regularly" and the first was up for half a second).
    const j = path.slice(0, k).findLastIndex((x) => x !== null);
    const before = j < 0 ? undefined : cands[j].find((c) => c.at === path[j]);
    let best = chosen;
    for (const c of cands[k]) {
      if (before && before.last < chosen.i && c.i <= before.last) continue;
      if (c.at >= best.at || c.at <= prev + 0.5 || c.at + c.reach < chosen.at) continue;
      let sameSentence = true;
      for (let j = c.i; j < chosen.i; j++) if (ends(j)) sameSentence = false;
      if (sameSentence) best = c;
    }
    // Then back over the short words that lead into it, said straight before with no break or punctuation ("Do you
    // think something is stuck…", "it can be treated"; not "understand that epilepsy…"), at most 1.5 s.
    let s = best.i;
    while (s > 0 && spoken[s].start - spoken[s - 1].end < 0.5 && !/[.,;:?!]$/.test(spoken[s - 1].text) && norm(spoken[s - 1].text).join("").length <= 5 && spoken[best.i].start - spoken[s - 1].start <= 1.5 && spoken[s - 1].start > prev + 0.5) s--;
    // It has been said by the end of the sentence its last word is in (or a pause of 0.6 s), at most 4 s on.
    let e = Math.max(chosen.last, best.last);
    while (e + 1 < spoken.length && !ends(e) && spoken[e + 1].start - spoken[e].end < 0.6 && spoken[e + 1].end - spoken[Math.max(chosen.last, best.last)].end < 4) e++;
    // `said`: when the last of the heading's own words has been said.
    return { at: spoken[s].start, end: spoken[e].end, said: spoken[Math.max(chosen.last, best.last)].end };
  });
}
