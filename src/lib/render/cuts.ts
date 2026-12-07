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

/** Kept ranges with [from, to] taken out. */
export function cutOut(segments: Segment[], from: number, to: number): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    if (s.to <= from || s.from >= to) out.push({ ...s });
    else {
      if (s.from < from) out.push({ from: s.from, to: from });
      if (s.to > to) out.push({ from: to, to: s.to });
    }
  }
  return out.filter((s) => s.to - s.from >= MIN_KEPT);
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
