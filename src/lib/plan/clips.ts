import type { Plan } from "./types";

/**
 * A planning sheet whose times name the camera file they are in ("C7470: 0:01-0:27"; a row without a name is in the
 * last one named). The files are joined into one recording, so each file's times are moved by where it starts there.
 */
type Part = { name: string; duration: number };

/** The camera files the sheet names, in its order. */
export function planClips(plan: Plan | null): string[] {
  return [...new Set([...(plan?.blocks ?? []), ...(plan?.cuts ?? [])].flatMap((b) => (b.clip ? [b.clip] : [])))];
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const names = (part: string, clip: string) => key(part.replace(/\.[a-z0-9]{2,4}$/i, "")).includes(key(clip));

/** Which part each file named in the sheet is: by its name, else (as many parts as files, none named) in order. */
function partOf(clips: string[], parts: Part[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of clips) {
    const i = parts.findIndex((p, k) => names(p.name, c) && ![...out.values()].includes(k));
    if (i >= 0) out.set(c, i);
  }
  if (!out.size && parts.length === clips.length) clips.forEach((c, i) => out.set(c, i));
  return out;
}

/** The parts in the sheet's order, when it names them all (files are often added in another order); else as given. */
export function partsInPlanOrder<T extends { name: string }>(plan: Plan | null, parts: T[]): T[] {
  const clips = planClips(plan);
  const found = clips.map((c) => parts.find((p) => names(p.name, c)));
  if (clips.length < 2 || found.some((p) => !p) || new Set(found).size !== clips.length) return parts;
  return [...(found as T[]), ...parts.filter((p) => !found.includes(p))];
}

/**
 * The plan's times in the joined recording's seconds. Can be done again when the parts change: each row keeps where its
 * file started (`clipStart`). Rows of a file that is not among the parts keep the sheet's own times (clipStart null)
 * and are not used (withoutMissingClips) until it is added.
 */
export function placeClips(plan: Plan, parts: Part[]): Plan {
  const clips = planClips(plan);
  if (!clips.length) return plan;
  const at = partOf(clips, parts);
  const startOf = (clip: string) => {
    const i = at.get(clip);
    return i === undefined ? null : Math.round(parts.slice(0, i).reduce((s, p) => s + p.duration, 0) * 1000) / 1000;
  };
  const move = <T extends { from: number; to: number | null; clip?: string; clipStart?: number | null }>(x: T): T & { by: number } => {
    if (!x.clip) return { ...x, by: 0 };
    const start = startOf(x.clip);
    const by = (start ?? 0) - (x.clipStart ?? 0);
    const t = (v: number) => Math.round((v + by) * 1000) / 1000;
    return { ...x, from: t(x.from), to: x.to === null ? null : t(x.to), clipStart: start, by };
  };
  const blocks = plan.blocks.map((b) => {
    const { by, ...moved } = move(b);
    const t = (v: number | null) => (v === null ? null : Math.round((v + by) * 1000) / 1000);
    return { ...moved, slides: b.slides.map((s) => ({ ...s, from: t(s.from), to: t(s.to) })) };
  });
  const cuts = plan.cuts.map((c) => {
    const { by: _by, ...moved } = move(c);
    void _by;
    return moved;
  });
  return { ...plan, blocks: blocks.sort((a, b) => Number(a.clipStart === null) - Number(b.clipStart === null) || a.from - b.from), cuts: cuts.sort((a, b) => a.from - b.from) };
}

/** Files the sheet names that are not among the recording's parts. */
export const missingClips = (plan: Plan | null): string[] =>
  [...new Set([...(plan?.blocks ?? []), ...(plan?.cuts ?? [])].flatMap((b) => (b.clip && b.clipStart === null ? [b.clip] : [])))];

/** Without the rows of files that are not there: their times mean nothing in this recording. */
export function withoutMissingClips(plan: Plan): Plan {
  if (!missingClips(plan).length) return plan;
  return { ...plan, blocks: plan.blocks.filter((b) => b.clipStart !== null), cuts: plan.cuts.filter((c) => c.clipStart !== null) };
}
