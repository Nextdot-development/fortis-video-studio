import type { Word } from "@/lib/media/transcribe";
import { cutOut } from "./cuts";
import type { Segment } from "./timeline";

type Pause = { start: number; end: number };

/** What a tidy cut takes out. */
export type TidyKind = "pause" | "filler" | "repeat" | "false-start";
export type TidyCut = { from: number; to: number; kind: TidyKind; text: string };

/** A pause longer than this is shortened. */
export const LONG_PAUSE = 0.7;
/**
 * What is left of a shortened pause: the Fortis editor left about 0.35 s between sentences. Most of it after the
 * last word (the sentence settles) and a little before the next (a breath in).
 */
export const KEEP_PAUSE = { after: 0.2, before: 0.15 };

/** Sounds that carry no words. "Like", "so" and "you know" are not here: they are often real words. */
const FILLERS = new Set(["um", "umm", "ummm", "uh", "uhh", "uhm", "uhmm", "er", "erm", "err", "ah", "ahh", "hmm", "hm", "hmmm", "mm", "mmm", "eh"]);
/** Words that are often said twice on purpose ("that that", "very very"). */
const DOUBLE_OK = new Set(["that", "had", "very", "really", "no", "yes", "bye", "ha", "so", "many", "more", "again",
  // Numbers read out digit by digit ("two two zero").
  "zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]);
/** Longest phrase looked for as a restart ("he checks the… he checks the blood pressure"). */
const MAX_PHRASE = 6;

const norm = (w: Word) => w.text.toLowerCase().replace(/[^a-z0-9']/g, "");
const round = (t: number) => Math.round(t * 1000) / 1000;
const mid = (w: Word) => (w.start + w.end) / 2;
const isFiller = (w: Word) => FILLERS.has(norm(w));
/** A broken-off word: "hyper-", "I—". */
const isFragment = (w: Word) => /[-–—]$/.test(w.text.trim()) && norm(w).length > 0;

/**
 * Whisper sometimes times a word inside the silence before it (the first word of a take, most often): a word that
 * lies inside a measured pause is moved to where the pause ends, when speech resumes, keeping its length (and
 * never past the next word); one that starts in a pause and ends after it starts when the pause ends.
 */
export function settleWords(words: Word[], pauses: Pause[]): Word[] {
  return words.map((w, i) => {
    // Starts in a silence but ends after it: the word really starts when the silence ends.
    const lead = pauses.find((p) => w.start >= p.start - 0.05 && w.start < p.end && w.end > p.end + 0.05 && p.end - p.start > 0.3);
    if (lead) return { ...w, start: round(lead.end) };
    const p = pauses.find((p) => w.start >= p.start - 0.05 && w.end <= p.end + 0.05 && p.end - p.start > 0.3);
    const next = words[i + 1];
    // Only when speech resumes after the pause: the last word of a take stays where whisper put it.
    if (!p || !next || next.start < p.end) return w;
    const start = Math.min(p.end, next.start - 0.02);
    if (start <= w.start) return w;
    return { ...w, start: round(start), end: round(Math.max(start + 0.05, Math.min(start + (w.end - w.start), next.start))) };
  });
}

/**
 * Puts a cut edge in the gap [lo, hi] between two words: inside a pause there if there is one (the point nearest
 * `t`, kept 30 ms from the pause's edges), else at `t` clamped to the gap. It never crosses a word.
 */
function edgeIn(t: number, lo: number, hi: number, pauses: Pause[]): number {
  let best: number | null = null;
  for (const p of pauses) {
    const from = Math.max(lo, p.start + 0.03);
    const to = Math.min(hi, p.end - 0.03);
    if (from > to) continue;
    const at = Math.min(to, Math.max(from, t));
    if (best === null || Math.abs(at - t) < Math.abs(best - t)) best = at;
  }
  return best ?? Math.min(hi, Math.max(lo, t));
}

/**
 * A cut that takes out the words `must` (consecutive, from index `i`) and the silence around them, its edges aimed
 * at `a` and `b` but kept in the gaps next to the words either side, inside a pause where one is.
 */
function cutAround(words: Word[], i: number, must: Word[], a: number, b: number, pauses: Pause[]): { from: number; to: number } | null {
  const prev = words[i - 1];
  const next = words[i + must.length];
  const first = must[0];
  const last = must[must.length - 1];
  const from = edgeIn(a, prev ? prev.end : first.start - 0.3, first.start, pauses);
  const to = edgeIn(b, last.end, next ? next.start : last.end + 0.3, pauses);
  return to - from < 0.08 ? null : { from: round(from), to: round(to) };
}

/**
 * Speech to take out of the kept parts, found in the transcript and the pauses: long pauses (shortened to
 * KEEP_PAUSE), filler sounds, a word or phrase said twice in a row (the first go is cut) and broken-off words.
 */
export function findTidyCuts(heard: Word[], pauses: Pause[], segments: Segment[]): TidyCut[] {
  const words = settleWords(heard, pauses);
  const kept = (t: number) => segments.some((s) => t >= s.from && t <= s.to);
  const found: TidyCut[] = [];

  // Long pauses inside a kept part. A word heard inside the pause (too quiet for the level meter) keeps it.
  for (const p of pauses) {
    if (p.end - p.start <= LONG_PAUSE || !kept(p.start) || !kept(p.end)) continue;
    const from = p.start + KEEP_PAUSE.after;
    const to = p.end - KEEP_PAUSE.before;
    // Whisper's own timing here (not the settled one): when unsure whether a word was said in the pause, keep it.
    if (heard.some((w) => mid(w) > from && mid(w) < to)) continue;
    found.push({ from: round(from), to: round(to), kind: "pause", text: "" });
  }

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!kept(mid(w))) continue;
    const prev = words[i - 1];
    const next = words[i + 1];

    // Filler sound: cut it with the silence around it, leaving a short gap between the words either side.
    if (isFiller(w)) {
      const a = prev ? Math.max(prev.end + 0.1, w.start - 0.15) : w.start - 0.05;
      const b = next ? Math.min(next.start - 0.05, w.end + 0.15) : w.end + 0.05;
      const cut = cutAround(words, i, [w], a, b, pauses);
      if (cut) found.push({ ...cut, kind: "filler", text: w.text });
      continue;
    }

    // Broken-off word: cut it up to the word that replaces it.
    if (isFragment(w) && next) {
      const cut = cutAround(words, i, [w], w.start - 0.03, next.start - 0.03, pauses);
      if (cut) found.push({ ...cut, kind: "false-start", text: w.text });
      continue;
    }

    // Said twice in a row: the longest repeated phrase first, so "he checks the he checks the" is one cut.
    for (let n = Math.min(MAX_PHRASE, Math.floor((words.length - i) / 2)); n >= 1; n--) {
      const first = words.slice(i, i + n);
      const second = words.slice(i + n, i + 2 * n);
      if (first.some((x, k) => !norm(x) || norm(x) !== norm(second[k]))) continue;
      if (n === 1 && (DOUBLE_OK.has(norm(w)) || /^\d+$/.test(norm(w)))) break;
      // The first ends a sentence: the next one starts with the same words on purpose ("…causes diabetes.
      // Diabetes and obesity…"); cutting it left half a sentence.
      if (/[.!?]["')\]]?$/.test(first[n - 1].text.trim())) break;
      // A restart is said straight away: a long silence between the two means they belong to different sentences.
      if (second[0].start - first[n - 1].end > 1.5) break;
      const cut = cutAround(words, i, first, first[0].start - 0.03, second[0].start - 0.03, pauses);
      if (cut) {
        found.push({ ...cut, kind: "repeat", text: first.map((x) => x.text).join(" ") });
        i += n - 1;
      }
      break;
    }
  }

  // In time order, overlaps merged (a filler inside a long pause is one cut).
  found.sort((a, b) => a.from - b.from);
  const out: TidyCut[] = [];
  for (const c of found) {
    const last = out.at(-1);
    if (last && c.from <= last.to + 0.05) {
      last.to = Math.max(last.to, c.to);
      if (c.kind !== "pause") {
        if (last.kind === "pause") last.kind = c.kind;
        last.text = [last.text, c.text].filter(Boolean).join(" ");
      }
    } else out.push({ ...c });
  }
  return out;
}

/** Kept parts with the tidy cuts taken out. */
export function applyTidy(segments: Segment[], cuts: { from: number; to: number }[]): Segment[] {
  return cuts.reduce((s, c) => cutOut(s, c.from, c.to), segments);
}

/** Plain name for each kind, for the Cuts tab. */
export const TIDY_LABEL: Record<TidyKind, string> = { pause: "Long pause", filler: "Filler", repeat: "Repeated", "false-start": "False start" };

/**
 * What a cut in the edit is, judged from the words it takes out: a tidy cut (pause, filler, repeat, false start)
 * or null for any other cut (planned or by hand). Lets the Cuts tab label cuts without storing where they came from.
 */
export function tidyKindOf(cut: { from: number; to: number }, words: Word[]): TidyKind | null {
  if (cut.to - cut.from > 3) return null;
  const inside = words.filter((w) => mid(w) >= cut.from && mid(w) <= cut.to);
  if (!inside.length) return "pause";
  if (inside.every(isFiller)) return "filler";
  if (inside.every((w) => isFiller(w) || isFragment(w))) return "false-start";
  // The words cut are said again straight after the cut.
  const after = words.filter((w) => mid(w) > cut.to).slice(0, inside.length);
  if (after.length === inside.length && inside.every((w, k) => norm(w) === norm(after[k]))) return "repeat";
  return null;
}
