import type { Segment, Timeline } from "./timeline";

/**
 * Guard of Honour (2026-12-16): the hospital's farewell to an organ donor. No one speaks: clips of the ceremony in order,
 * dissolving into one another and into the end screen, a few lines of tribute in black boxes, music only. Measured on its
 * sample (YouTube e6iEzrDNgtc, 109.6 s + end screen). Safe in the browser.
 */
export const GUARD = {
  /** Each join, and the last clip into the end screen. */
  dissolve: 0.6,
  /** The text's fade in and out. */
  fade: 0.6,
  /** Several clips: one longer than this is shown for its middle part only (the sample's shots last 4 to 17 s). */
  longClip: 15, shownOf: 12,
  shortest: 1.5,
  /** The first line's start; the share of the film the lines are spread over (the rest is the ceremony alone). */
  first: 0.3, share: 0.62,
  gap: 0.6,
  /** Music as loud as the sample's (LUFS). */
  music: -13.3,
} as const;

/** A line of tribute; `at`: film seconds set by hand, else it is placed by itself. */
export type GuardLine = { text: string; at?: { from: number; to: number } | null };
/** What is shown of a clip (seconds in that clip), or `off`: left out. Kept by the clip's own file, whatever the order. */
export type GuardClipChoice = { from?: number; to?: number; off?: boolean };
export type GuardSettings = { lines?: GuardLine[]; clips?: Record<string, GuardClipChoice> };
/** A clip as the edit uses it, for the Tribute tab. `start`: where it begins in the film; null when left out. */
export type GuardClip = { key: string; name: string; duration: number; from: number; to: number; off: boolean; start: number | null };

/** The sample's words, with the hospital's name. */
export function defaultGuardLines(hospital: string | null | undefined): string[] {
  return [
    `At ${(hospital || "Fortis Hospital").replace(/,\s*/g, " ")}, we pay tribute to a courageous organ donor`,
    "whose selfless act will bring hope and new beginnings to many.",
    "Every life leaves a story behind.",
    "But some leave a legacy that gives others the gift of life.",
    "As we come together for this final Guard of Honour, our doctors, nurses, and caregivers",
    "express their deepest gratitude and respect for the donor and their family.",
    "With heartfelt condolences, we pray for strength, peace, and comfort for their loved ones.",
  ];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Settings as the browser sends them, cleaned. */
export function cleanGuard(v: unknown): GuardSettings {
  const g = (v ?? {}) as { lines?: unknown; clips?: unknown };
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? r2(x) : undefined);
  const out: GuardSettings = {};
  if (Array.isArray(g.lines))
    out.lines = g.lines.slice(0, 20).flatMap((l) => {
      const text = typeof l?.text === "string" ? l.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
      const from = num(l?.at?.from), to = num(l?.at?.to);
      return text ? [{ text, at: from !== undefined && to !== undefined && to > from + 0.5 ? { from, to } : null }] : [];
    });
  if (g.clips && typeof g.clips === "object")
    out.clips = Object.fromEntries(
      Object.entries(g.clips as Record<string, GuardClipChoice>)
        .slice(0, 200)
        .map(([k, c]) => [k.slice(0, 120), { ...(num(c?.from) === undefined ? {} : { from: num(c.from) }), ...(num(c?.to) === undefined ? {} : { to: num(c.to) }), ...(c?.off === true ? { off: true } : {}) }]),
    );
  return out;
}

/** Seconds a line needs to be read in peace. */
const reading = (text: string) => Math.max(3.5, 1.2 + text.split(/\s+/).length * 0.42);

/** When each line is up: in order over the first part of the film, longer lines longer; those set by hand as set. */
export function placeLines(lines: GuardLine[], total: number): { shown: { text: string; start: number; end: number }[]; tight: boolean } {
  const auto = lines.filter((l) => !l.at);
  const need = auto.map((l) => reading(l.text));
  const sum = need.reduce((a, b) => a + b, 0);
  const room = Math.max(1, total - GUARD.first - GUARD.dissolve);
  const least = sum + GUARD.gap * auto.length;
  // Spread over the film's first part when they fit there; else as far as they need; at most the whole film.
  const span = Math.min(room, Math.max(least, Math.min(total * GUARD.share, least * 1.6)));
  let at = GUARD.first;
  let n = 0;
  const placed = lines.map((l) => {
    if (l.at) return { text: l.text, start: l.at.from, end: Math.min(l.at.to, total) };
    const want = need[n++];
    const slot = (span * want) / sum;
    const start = at;
    at += slot;
    return { text: l.text, start: r3(start), end: r3(start + Math.min(want * 1.4, Math.max(1, slot - GUARD.gap))) };
  });
  // One line at a time: each gives way to the next.
  const shown = placed.filter((l) => l.start < total - 1).sort((a, b) => a.start - b.start);
  shown.forEach((l, i) => {
    const next = shown[i + 1];
    if (next && l.end > next.start - 0.1) l.end = r3(Math.max(l.start, next.start - 0.1));
  });
  return { shown: shown.filter((l) => l.end - l.start >= 1), tight: least > room + 0.01 };
}

export function guardTimeline(input: { parts: { key: string; name: string; duration: number }[]; duration: number; hospital: string | null; settings: GuardSettings | null | undefined }): Timeline {
  const G = GUARD;
  const warnings: string[] = [];
  const several = input.parts.length > 1;
  const segments: Segment[] = [];
  const clips: GuardClip[] = [];
  let offset = 0;
  let film = 0;
  for (const p of input.parts) {
    const length = Math.min(p.duration, Math.max(0, input.duration - offset));
    const own = input.settings?.clips?.[p.key] ?? {};
    const long = several && length > G.longClip;
    const auto = long ? { from: (length - G.shownOf) / 2, to: (length + G.shownOf) / 2 } : { from: 0, to: length };
    let from = Math.min(own.from ?? (own.to !== undefined ? 0 : auto.from), Math.max(0, length - G.shortest));
    let to = Math.min(own.to ?? (own.from !== undefined ? length : auto.to), length);
    if (to - from < G.shortest) [from, to] = [Math.max(0, Math.min(from, length - G.shortest)), Math.min(length, Math.max(to, from + G.shortest))];
    const off = own.off === true || length < 0.5;
    clips.push({ key: p.key, name: p.name, duration: r2(length), from: r2(from), to: r2(to), off, start: off ? null : r2(film) });
    if (!off) {
      // The dissolve into the next clip plays on after the cut, so the cut comes that much before the clip's end.
      const seg = { from: r3(offset + from), to: r3(offset + Math.max(from + (to - from) / 2, to - G.dissolve)) };
      segments.push(seg);
      film += seg.to - seg.from;
    }
    offset += p.duration;
  }
  if (!segments.length) {
    warnings.push("Every clip is switched off, so the whole recording is shown. Switch the clips you want back on in the Tribute tab.");
    segments.push({ from: 0, to: r3(Math.max(1, input.duration - G.dissolve)) });
    film = segments[0].to;
  }
  const lines = input.settings?.lines ?? defaultGuardLines(input.hospital).map((text) => ({ text }));
  const { shown, tight } = placeLines(lines, film);
  if (tight) warnings.push(`The film is ${Math.round(film)} s long, too short to read all ${lines.length} lines in peace. Show more of the clips, or use fewer lines, in the Tribute tab.`);
  return {
    format: "long",
    duration: r3(film),
    segments,
    panels: [],
    brolls: [],
    titleCards: [],
    plate: null,
    warnings,
    captions: shown,
    captionStyle: "guard",
    dissolve: G.dissolve,
    guard: { clips },
  };
}
