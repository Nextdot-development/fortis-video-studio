import type { Segment } from "./timeline";

export type Cut = Segment & { label: string };

/** Everything the edit leaves out of the raw recording, as cuts. */
export function cutsOf(segments: Segment[], duration: number): Cut[] {
  const cuts: Cut[] = [];
  if (segments[0] && segments[0].from > 0.05) cuts.push({ from: 0, to: segments[0].from, label: "Before the start" });
  segments.forEach((s, i) => {
    const next = segments[i + 1];
    if (next) cuts.push({ from: s.to, to: next.from, label: "Cut" });
  });
  const last = segments.at(-1);
  if (last && duration - last.to > 0.05) cuts.push({ from: last.to, to: duration, label: "After the end" });
  return cuts;
}

/** Kept ranges once some cuts are restored. */
export function restore(segments: Segment[], cuts: Cut[]): Segment[] {
  const all = [...segments, ...cuts].map((s) => ({ from: s.from, to: s.to })).sort((a, b) => a.from - b.from);
  const out: Segment[] = [];
  for (const s of all) {
    const last = out.at(-1);
    if (last && s.from <= last.to + 0.001) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** How far a hand-made cut's edge may move to land in a pause. */
export const SNAP_REACH = 0.6;

/**
 * Moves one edge of a hand-made cut into a pause: left alone if it already is in one, else to the nearest point
 * of a pause within SNAP_REACH (a little inside it, so no breath or syllable is clipped). `snapped` is false when no
 * pause is near: the cut is then exactly where it was asked for.
 */
export function snapEdge(t: number, pauses: { start: number; end: number }[]): { at: number; snapped: boolean } {
  if (pauses.some((p) => t >= p.start && t <= p.end)) return { at: t, snapped: true };
  let best: { at: number; d: number } | null = null;
  for (const p of pauses) {
    // The nearest point inside the pause (kept 50 ms from its edges), so no more is cut than asked for.
    const inner = { from: Math.min(p.start + 0.05, (p.start + p.end) / 2), to: Math.max(p.end - 0.05, (p.start + p.end) / 2) };
    const at = Math.min(inner.to, Math.max(inner.from, t));
    const d = Math.min(Math.abs(t - p.start), Math.abs(t - p.end));
    if (d <= SNAP_REACH && (!best || d < best.d)) best = { at, d };
  }
  return best ? { at: Math.round(best.at * 1000) / 1000, snapped: true } : { at: t, snapped: false };
}

/** Shortest kept piece worth showing; anything shorter would flash on screen, so it goes too. */
export const MIN_KEPT = 0.3;

/**
 * Kept ranges with [from, to] taken out. Only what this cut leaves either side of it may be too short to keep
 * (`worth`); every other kept part stays as it is, however short (2026-12-15: cutting one word took out short words
 * put back elsewhere).
 */
export function cutOut(segments: Segment[], from: number, to: number, worth = (s: Segment) => s.to - s.from >= MIN_KEPT): Segment[] {
  return segments.flatMap((s) => {
    if (s.to <= from || s.from >= to) return [{ ...s }];
    const left = [
      ...(s.from < from ? [{ from: s.from, to: from }] : []),
      ...(s.to > to ? [{ from: to, to: s.to }] : []),
    ];
    return left.filter(worth);
  });
}

/**
 * Moves an existing cut to new times: the old cut is put back, then [from, to] is cut with each end moved into
 * a pause like any hand-made cut. `snapped` says whether each end landed in a pause.
 */
export function retime(segments: Segment[], cut: Cut, from: number, to: number, pauses: { start: number; end: number }[]) {
  const a = snapEdge(from, pauses);
  const b = snapEdge(to, pauses);
  return { segments: cutOut(restore(segments, [cut]), a.at, b.at), from: a, to: b };
}

type SpokenWord = { start: number; end: number };

/** The part of the recording word `i` takes: the word, and half the pause on either side (at most 0.4 s). */
export function wordSpan(words: SpokenWord[], i: number): Segment {
  const w = words[i];
  const prev = words[i - 1];
  const next = words[i + 1];
  // Words whose times overlap meet half way (a negative share), so neither takes the other's middle.
  const before = prev ? Math.max(Math.min(0.4, (w.start - prev.end) / 2), (w.start - w.end) / 3) : 0.15;
  const after = next ? Math.max(Math.min(0.4, (next.start - w.end) / 2), (w.start - w.end) / 3) : 0.15;
  return { from: Math.max(0, Math.round((w.start - before) * 1000) / 1000), to: Math.round((w.end + after) * 1000) / 1000 };
}

/** Left by a click in the transcript: kept when a word is in it, however short; a bare sliver of silence is not. */
const holdsWord = (words: SpokenWord[]) => (s: Segment) => s.to - s.from >= MIN_KEPT || words.some((w) => isKept([s], w));

/**
 * Words `a` to `b` (indices, either order) cut out of the film, or put back in (`keep`), as clicked in the Cuts tab's
 * transcript (2026-12-14). Each reaches half way into the pause around it, so a cut or a join lands in the silence.
 */
export function toggleWords(segments: Segment[], words: SpokenWord[], a: number, b: number, keep: boolean): Segment[] {
  const [i, j] = a <= b ? [a, b] : [b, a];
  const from = wordSpan(words, i).from;
  const to = wordSpan(words, j).to;
  return keep ? restore(segments, [{ from, to, label: "" }]) : cutOut(segments, from, to, holdsWord(words));
}

/** Start and end of the video, and (`beforeCuts`) what they were before words outside them were put back. */
type Range = { start?: number | null; end?: number | null; startWord?: string; endWord?: string; beforeCuts?: Range | null };

/**
 * Parts put back by hand before the video's start or after its end move that start or end, or they would be cut again
 * when the film is made. Cleared cuts (`segments` null) bring the old start and end back. Null: nothing to change.
 */
export function rangeForCuts(segments: Segment[] | null, bounds: { start: number | null; end: number | null }, range: Range | null): { range: Range | null } | null {
  if (!segments?.length) return range?.beforeCuts !== undefined ? { range: range.beforeCuts } : null;
  const first = segments[0].from;
  const last = segments.at(-1)!.to;
  const early = bounds.start !== null && first < bounds.start - 0.05;
  const late = bounds.end !== null && last > bounds.end + 0.05;
  if (!early && !late) return null;
  // A start or end moved this way is no longer at the word typed for it.
  const { startWord, endWord, ...times } = range ?? {};
  const words = { ...(startWord && !early ? { startWord } : {}), ...(endWord && !late ? { endWord } : {}) };
  return { range: { ...times, ...words, ...(early ? { start: first } : {}), ...(late ? { end: last } : {}), beforeCuts: range?.beforeCuts !== undefined ? range.beforeCuts : range } };
}

/** Whether a word is in the film (its middle inside a kept part). */
export const isKept = (segments: Segment[], w: SpokenWord) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to);

/** A pause shown in the transcript from this long (seconds). */
export const SHOWN_PAUSE = 0.3;
/** What is left of a pause cut by clicking it: a breath either side. */
const BREATH = { after: 0.08, before: 0.07 };

/** The silence between word `i` and the next, and how much of it is in the film. */
export function pauseAfter(segments: Segment[], words: SpokenWord[], i: number): { from: number; to: number; kept: number } | null {
  const w = words[i];
  const next = words[i + 1];
  if (!next || next.start - w.end < SHOWN_PAUSE) return null;
  const kept = segments.reduce((sum, s) => sum + Math.max(0, Math.min(s.to, next.start) - Math.max(s.from, w.end)), 0);
  return { from: w.end, to: next.start, kept: Math.round(kept * 100) / 100 };
}

/**
 * A pause clicked in the transcript (2026-12-14): cut down to a breath when it is in the film, put back whole when
 * it was cut. Only pauses between two words that are both in the film are cut.
 */
export function togglePause(segments: Segment[], words: SpokenWord[], i: number): Segment[] {
  const p = pauseAfter(segments, words, i);
  if (!p) return segments;
  if (p.kept > BREATH.after + BREATH.before + 0.05) {
    if (!isKept(segments, words[i]) || !isKept(segments, words[i + 1])) return segments;
    return cutOut(segments, p.from + BREATH.after, p.to - BREATH.before, holdsWord(words));
  }
  return restore(segments, [{ from: p.from, to: p.to, label: "" }]);
}
