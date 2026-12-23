/**
 * BG cut: zooming in on the doctor (2026-12-17), measured frame by frame on the Fortis channel's BG cut Short bMRDwMQGAXs
 * (49 s): the film opens with a steady push-in from 100 to 120 % over its first sentence (6 s), then cuts back; later,
 * now and then, a light flash leads to the doctor at 120 % for 1.8 to 3.4 s and a straight cut back as the phrase ends.
 * Never under b-roll. Safe in the browser.
 */
export const ZOOM = {
  scale: 1.2,
  /** The point that stays where it is, as shares of the frame: the doctor's face and chest keep their place. */
  anchor: { x: 0.5, y: 0.45 },
  push: { min: 3, max: 7 },
  hold: { min: 1.8, want: 2.8, max: 3.6 },
  /**
   * From one zoom's end to the next one's start, and kept clear before the film's end (seconds). 10 s apart since
   * 2026-12-22 (the user: too much zooming in and out; it had been 4 s, a zoom every 10 s of the film).
   */
  apart: 10, clear: 2,
  /** Kept clear of a cut in the speech: none inside a zoom, nor this soon before it starts (seconds). */
  cutClear: 0.5,
} as const;

/** A zoom in the film (seconds). `push`: grows from 100 % to full size over its length; else full size throughout. */
export type Zoom = { start: number; end: number; push?: boolean };

type Said = { text: string; start: number; end: number };
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Where the doctor is zoomed in on. `words`: what is said, in the film's seconds. Each zoom starts as a sentence (else a
 * phrase) does, or as a b-roll leaves, and ends with one. `cuts`: where the speech jumps (film seconds): a zoom never
 * has one inside it (2026-12-22: one at 0:32 had two, and jerked), nor starts just after one.
 */
export function placeZooms(words: Said[], brolls: { start: number; end: number }[], total: number, cuts: number[] = []): Zoom[] {
  const Z = ZOOM;
  const zooms: Zoom[] = [];
  // The joins between phrases, and how good a place each is: a full stop best, then a comma or a pause.
  const joins = words.slice(0, -1).flatMap((w, i) => {
    const next = words[i + 1];
    const weight = /[.!?।]$/.test(w.text) ? 3 : /[,;:]$/.test(w.text) ? 2 : next.start - w.end >= 0.25 ? 1 : 0;
    return weight ? [{ end: w.end, next: next.start, weight }] : [];
  });
  const covers = [...brolls].sort((a, b) => a.start - b.start);
  /** How long the doctor is alone on screen from `t`. */
  const alone = (t: number) => {
    if (covers.some((b) => b.start < t - 0.01 && b.end > t + 0.01) || cuts.some((c) => c > t - Z.cutClear && c <= t + 0.01)) return 0;
    // Up to the next b-roll or cut in the speech.
    return Math.min(total, ...covers.filter((b) => b.end > t + 0.01).map((b) => b.start), ...cuts.filter((c) => c > t + 0.01)) - t;
  };
  /** The best join to leave on between `from` and `to` (near `want`), else null. */
  const leave = (from: number, to: number, want: number) =>
    joins.filter((j) => j.end >= from && j.end <= to).sort((a, b) => Math.abs(a.end - want) - a.weight * 0.6 - (Math.abs(b.end - want) - b.weight * 0.6))[0] ?? null;

  const first = alone(0);
  if (first >= Z.push.min) {
    const most = Math.min(Z.push.max, first);
    const out = leave(Z.push.min, most - 0.05, 6);
    const end = out ? Math.min(out.end + 0.1, out.next) : first <= Z.push.max ? first : null;
    if (end !== null && end <= total - Z.clear) zooms.push({ start: 0, end: round(end), push: true });
  }

  let free = (zooms.at(-1)?.end ?? 0) + (zooms.length ? 2 : Z.apart);
  const starts = [
    ...joins.filter((j) => j.weight >= 2).map((j) => ({ at: Math.max(j.end, j.next - 0.08), weight: j.weight })),
    ...covers.map((b) => ({ at: b.end, weight: 4 })),
  ].sort((a, b) => a.at - b.at);
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (s.at < free) continue;
    // A better place within the next 1.5 s is worth the wait.
    if (starts.slice(i + 1).some((x) => x.at <= s.at + 1.5 && x.weight > s.weight && alone(x.at) >= Z.hold.min + 0.2)) continue;
    const room = Math.min(alone(s.at), total - Z.clear - s.at);
    if (room < Z.hold.min) continue;
    const most = Math.min(Z.hold.max, room);
    const out = leave(s.at + Z.hold.min, s.at + most, s.at + Z.hold.want);
    const end = out ? Math.min(out.end + 0.1, out.next, s.at + most) : s.at + Math.min(Z.hold.want, most);
    zooms.push({ start: round(s.at), end: round(end) });
    free = end + Z.apart;
  }
  return zooms;
}

/**
 * FFmpeg filters that zoom in on a picture before it is scaled to the film, so a 4K recording stays sharp. A push grows
 * evenly over `count` frames (`skip`: frames of it gone by), worked out in parts of a pixel so it does not shake.
 */
export function zoomFilters(push: { count: number; skip: number } | null): string {
  const { scale, anchor } = ZOOM;
  if (!push) return `crop=w='trunc(iw/${scale}/2)*2':h='trunc(ih/${scale}/2)*2':x='(iw-ow)*${anchor.x}':y='(ih-oh)*${anchor.y}'`;
  const k = `(1/(1+${(scale - 1).toFixed(3)}*min((on+${push.skip})/${Math.max(1, push.count - 1)},1)))`;
  const x0 = `W*${anchor.x}*(1-${k})`, y0 = `H*${anchor.y}*(1-${k})`;
  const x1 = `${x0}+W*${k}`, y1 = `${y0}+H*${k}`;
  return `perspective=x0='${x0}':y0='${y0}':x1='${x1}':y1='${y0}':x2='${x0}':y2='${y1}':x3='${x1}':y3='${y1}':interpolation=cubic:sense=source:eval=frame`;
}
