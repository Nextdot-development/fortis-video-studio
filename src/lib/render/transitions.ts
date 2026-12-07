import type { BrollWindow, Segment, TitleCard } from "./timeline";

/**
 * Which cut gets which transition, as the samples do it (docs/house-style.md, "Transitions"):
 * - every cut into or out of b-roll (also b-roll → b-roll): a fast blur slide with the whoosh;
 * - a cut inside the doctor's speech (a jump cut) is a plain straight cut, no effect (Fortis, 2026-12-03);
 *   `jumpTimes` finds those cuts (the light-leak flash once used there is no longer added);
 * - everything else is a straight cut.
 */

const EDGE = 0.05;

/** Output seconds where b-roll starts or ends, except at the very start and end of the film. */
export function slideTimes(brolls: BrollWindow[], total: number): number[] {
  const times: number[] = [];
  for (const b of [...brolls].sort((x, y) => x.start - y.start)) {
    for (const t of [b.start, b.end]) {
      if (t > EDGE && t < total - EDGE && !times.some((x) => Math.abs(x - t) < EDGE)) times.push(t);
    }
  }
  return times.sort((a, b) => a - b);
}

/** Output seconds where two kept parts of the recording meet while the doctor is on screen. */
export function jumpTimes(segments: Segment[], cover: (BrollWindow | TitleCard)[], total: number, clear = 0.3): number[] {
  const joins: number[] = [];
  let acc = 0;
  for (const s of segments.slice(0, -1)) {
    acc += s.to - s.from;
    joins.push(acc);
  }
  return joins.filter((j) => j > clear && j < total - clear && !cover.some((c) => j > c.start - clear && j < c.end + clear));
}
