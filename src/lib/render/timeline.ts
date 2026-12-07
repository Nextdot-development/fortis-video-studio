import type { Pause } from "@/lib/media/audio";
import type { Word } from "@/lib/media/transcribe";
import { alignStart } from "./align";
import { spokenSlots, SPOKEN_MIN, type SpokenSlot } from "./spoken-brolls";
import { applyTidy, findTidyCuts, settleWords } from "./tidy";
import type { Plan } from "@/lib/plan/types";
import type { CaptionPhrase } from "./bgcut";
import type { Caption, MythCard } from "./myth";

export type Format = "short" | "long";

/** A kept range of the raw recording, in raw seconds. */
export type Segment = { from: number; to: number };

/** On-screen text for one planning block, in output seconds. */
export type Panel = {
  block: number;
  start: number;
  end: number;
  text: string;
  keywords: string[];
  bullets: string[];
  /** Text size as a share of the house size; absent = 100 %. */
  size?: number;
};

/**
 * `byHand`: the editor set this b-roll's times in the B-roll tab. `cue`: the words the doctor says when it appears
 * (for slides the planning document gives no times of their own).
 */
export type BrollWindow = { slide: number; start: number; end: number; byHand?: boolean; cue?: string };
export type TitleCard = { block: number; text: string; slide: number | null; start: number; end: number };

export type Timeline = {
  format: Format;
  /** Length of the edited speaker part, before the end screen. */
  duration: number;
  segments: Segment[];
  panels: Panel[];
  brolls: BrollWindow[];
  titleCards: TitleCard[];
  /** `pace` < 1: the plate's opening and closing play faster to fit a short gap. */
  plate: { start: number; end: number; pace?: number } | null;
  warnings: string[];
  /** Myth vs Fact: short subtitles from the transcript (seconds of the doctor's edited speech). */
  captions?: Caption[];
  /**
   * Cards put between the doctor's speech (see myth.ts): Myth vs Fact's intro, title and question cards; BG cut's
   * opening poster.
   */
  myth?: { cards: MythCard[] };
  /** BG cut: word-by-word captions (bgcut.ts). */
  phrases?: CaptionPhrase[];
  /** BG cut: the name strip's times (placed like the name plate); `plate` is null in BG cut. */
  strip?: { start: number; end: number } | null;
};

export const MIN_BROLL = 2;
/** Shortest b-roll when several slides share one row's time. */
export const SHARED_MIN = 1;
/**
 * Name plate length: its opening (until the name has finished typing), a hold of at least 2.2 s with every
 * detail on screen, and its closing. Opening/closing come from the samples (see plate.ts TIMING).
 */
export const PLATE_IN = { short: 2.67, long: 3.52 } as const;
export const PLATE_OUT = { short: 0.9, long: 1.22 } as const;
/** Samples show the complete plate for ≈ 1.1 s; we hold it for 3 s so every detail can be read. */
export const PLATE_FULL_VIEW = 3;
/** Fastest the plate's opening/closing may play to fit a short gap. */
const MIN_PACE = 0.65;
export const PLATE = { short: PLATE_IN.short + PLATE_FULL_VIEW + PLATE_OUT.short, long: PLATE_IN.long + PLATE_FULL_VIEW + PLATE_OUT.long } as const;
const MIN_PANEL = 1;
const EDGE = 0.12;
/** Pause lengths (s): a sentence end, and the longest breath inside a sentence. */
const SENTENCE_END = 0.6;
const BREATH = 0.45;

type Ctx = { pauses: Pause[]; duration: number; warnings: string[] };

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const len = (p: Pause) => p.end - p.start;

/** Where to enter when speech starts at about `t`: the end of the pause just before it. */
/** `why` names the cut for the warning; text placement passes none and silently uses the planned time. */
export function snapIn(ctx: Ctx, t: number, why?: string, reach: number[] = [0.8, 2]): number {
  if (t <= 0.3) return 0;
  for (const win of reach) {
    const near = ctx.pauses.filter((p) => p.end >= t - win && p.end <= t + win);
    if (near.length) {
      const p = near.reduce((a, b) => (Math.abs(a.end - t) <= Math.abs(b.end - t) ? a : b));
      return Math.max(0, p.end - Math.min(EDGE, len(p) / 2));
    }
  }
  if (why) ctx.warnings.push(`${why}: no pause where the speaker starts near ${fmt(t)}, so the cut is at the planned time. Listen to it in the Cuts tab.`);
  return t;
}

/**
 * Where to leave when the speaker finishes during second `t`: inside the pause that ends the sentence.
 * A sentence end is a pause of 0.6 s or more. Planning times can be a few seconds early, so if the speaker
 * is clearly still mid-sentence (only short breaths) the search runs on up to 5 s; it never stops in a breath.
 */
export function snapOut(ctx: Ctx, t: number, why?: string): number {
  const at = (p: Pause) => Math.min(ctx.duration, p.start + Math.min(EDGE, len(p) / 2));
  const first = (lo: number, hi: number, min: number) => ctx.pauses.find((p) => p.start >= lo && p.start <= hi && len(p) >= min);
  const sentence = first(t - 0.3, t + 2.5, SENTENCE_END);
  if (sentence) return at(sentence);
  const late = first(t + 2.5, t + 5, SENTENCE_END);
  if (late && ctx.pauses.every((p) => p.start < t - 0.3 || p.start >= late.start || len(p) < BREATH)) return at(late);
  const fallback = first(t - 0.3, t + 2.5, 0.25) ?? first(t - 0.3, t + 5, 0.15);
  if (fallback) return at(fallback);
  if (t + 1 >= ctx.duration) return ctx.duration;
  if (why) ctx.warnings.push(`${why}: no pause where the speaker stops near ${fmt(t)}, so the cut is at the planned time. Listen to it in the Cuts tab.`);
  return Math.min(ctx.duration, t + 1);
}

/** Holds text until the next pause after the point (a little into it). */
function holdUntil(ctx: Ctx, t: number): number {
  const p = ctx.pauses.find((p) => p.start >= t - 0.3 && p.start <= t + 2.5 && len(p) >= 0.18);
  return p ? p.start + Math.min(0.3, len(p)) : t + 1;
}

function subtract(keep: Segment[], cut: Segment): Segment[] {
  return keep.flatMap((s) => {
    if (cut.to <= s.from || cut.from >= s.to) return [s];
    return [
      ...(cut.from > s.from ? [{ from: s.from, to: cut.from }] : []),
      ...(cut.to < s.to ? [{ from: cut.to, to: s.to }] : []),
    ];
  });
}

/** Sorted kept parts, overlapping ones (or ones less than `gap` apart) joined. */
function mergeSegments(segs: Segment[], gap = 0.3): Segment[] {
  const out: Segment[] = [];
  for (const s of [...segs].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from <= last.to + gap) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out.filter((s) => s.to - s.from > 0.05);
}

/** Output time → raw time (the inverse of toOutput). */
export function toRaw(segments: Segment[], t: number): number {
  let acc = 0;
  for (const s of segments) {
    if (t <= acc + s.to - s.from) return s.from + Math.max(0, t - acc);
    acc += s.to - s.from;
  }
  return segments.at(-1)?.to ?? t;
}

/** Raw time → output time. Times inside a cut map to the start of the next kept segment. */
export function toOutput(segments: Segment[], raw: number): number {
  let acc = 0;
  for (const s of segments) {
    if (raw < s.from) return acc;
    if (raw <= s.to) return acc + raw - s.from;
    acc += s.to - s.from;
  }
  return acc;
}

export function keptSegments(plan: Plan, ctx: Ctx): Segment[] {
  const firstSpeech = ctx.pauses[0]?.start === 0 ? ctx.pauses[0].end : 0;
  const lastPause = ctx.pauses.at(-1);
  const lastSpeech = lastPause && lastPause.end >= ctx.duration - 0.05 ? lastPause.start : ctx.duration;

  if (plan.mode === "script") {
    const runs: Segment[] = [];
    for (const b of plan.blocks) {
      const to = b.to ?? b.from + 2;
      const last = runs.at(-1);
      if (last && b.from <= last.to + 1.5) last.to = Math.max(last.to, to);
      else runs.push({ from: b.from, to });
    }
    return mergeSegments(runs.map((r) => ({ from: snapIn(ctx, r.from, `Part from ${fmt(r.from)}`), to: snapOut(ctx, r.to, `Part ending ${fmt(r.to)}`) })));
  }

  const start = plan.start ? snapIn(ctx, plan.start.time, `Start ${fmt(plan.start.time)}`) : Math.max(0, firstSpeech - EDGE);
  const end = plan.end ? snapOut(ctx, plan.end.time, `End ${fmt(plan.end.time)}`) : Math.min(ctx.duration, lastSpeech + 0.3);
  let keep: Segment[] = [{ from: start, to: Math.max(start, end) }];
  for (const c of plan.cuts) {
    const why = `Cut ${fmt(c.from)}–${fmt(c.to)}`;
    keep = subtract(keep, { from: snapOut(ctx, c.from - 1, why), to: snapIn(ctx, c.to + 1, why) });
  }
  return mergeSegments(keep);
}

export function buildTimeline(input: {
  plan: Plan;
  pauses: Pause[];
  duration: number;
  format: Format;
  /** Slides that have a b-roll file. */
  slidesWithMedia: number[];
  /** Kept raw ranges chosen in the Cuts tab; replaces the automatic ones. */
  segments?: Segment[] | null;
  /** Name plate times set by hand, in raw-recording seconds; replaces the automatic placement. */
  plateAt?: { from: number; to: number } | null;
  /**
   * Length of each slide's video clip (seconds). A b-roll is never longer than its clip: clips are not looped, so
   * nothing plays twice. Photos (no entry) can be any length.
   */
  brollLength?: Record<number, number> | null;
  /** B-roll times set by hand, per slide, in raw-recording seconds; replace the planned times. */
  brollAt?: Record<number, { from: number; to: number }> | null;
  /** Words spoken in the recording (whisper.cpp): subtitles start when their words are actually said. */
  words?: Word[] | null;
  /** Take out long pauses, fillers, repeats and false starts found in the transcript (default on). */
  tidy?: boolean;
  /** False: no name plate (Myth vs Fact introduces the doctor on its own card). */
  plate?: boolean;
}): Timeline {
  const { plan, format } = input;
  if (input.words?.length) input = { ...input, words: settleWords(input.words, input.pauses) };
  const ctx: Ctx = { pauses: input.pauses, duration: input.duration, warnings: [] };
  // Saved cuts keep their small gaps: a tidy cut of a filler can be a fifth of a second.
  let segments = input.segments?.length ? mergeSegments(input.segments, 0.05) : keptSegments(plan, ctx);
  // Cuts chosen by hand already include (or deliberately restore) the tidy cuts.
  if (!input.segments?.length && input.tidy !== false && input.words?.length) segments = applyTidy(segments, findTidyCuts(input.words, input.pauses, segments));
  const total = segments.reduce((s, x) => s + x.to - x.from, 0);
  const out = (raw: number) => toOutput(segments, raw);
  const inside = (raw: number) => segments.some((s) => raw >= s.from - 0.01 && raw <= s.to + 0.01);

  const panels: Panel[] = [];
  const titleCards: TitleCard[] = [];
  const windows: { block: number; start: number; end: number }[] = [];
  let prevRaw = -Infinity;
  plan.blocks.forEach((b, i) => {
    // Text only looks close to its planned time, so it never jumps onto the next point.
    // Subtitles (a script of what is said) start when their words are said, found in the transcript. Shorts
    // headings are not aligned: editors show a heading at the start of the point it introduces, not when its
    // words are spoken (Shorts 2: aligning moved one 4 s later than the editor put it).
    const said = input.words?.length && plan.mode === "script" && !b.titleCard ? alignStart(input.words, b.text, b.from) : null;
    const from = said !== null && (b.to === null || said < b.to) ? said : b.from;
    let rawStart = snapIn(ctx, from, undefined, [0.8]);
    // Two blocks must not snap onto the same pause.
    if (rawStart <= prevRaw + 0.2) rawStart = Math.max(from, prevRaw + 0.2);
    prevRaw = rawStart;
    const rawEnd = holdUntil(ctx, b.to ?? b.from);
    if (!inside(rawStart) && !inside(rawEnd)) return;
    windows.push({ block: i, start: out(rawStart), end: Math.max(out(rawStart), out(rawEnd)) });
  });
  windows.forEach((w, k) => {
    const next = windows[k + 1];
    if (next && w.end > next.start - 0.05) w.end = Math.max(w.start, next.start - 0.05);
    if (w.end - w.start < MIN_PANEL) w.end = Math.max(w.start, Math.min(next ? next.start - 0.05 : total, w.start + MIN_PANEL));
    const b = plan.blocks[w.block];
    if (w.end - w.start < 0.3) {
      ctx.warnings.push(`“${(b.titleCard ?? b.text).slice(0, 40)}” would be on screen for under 0.3 s, so it is left out. Check its times in On-screen text.`);
      return;
    }
    if (b.titleCard) {
      titleCards.push({ block: w.block, text: b.titleCard, slide: b.slides[0]?.number ?? null, start: w.start, end: Math.max(w.end, w.start + 4) });
    } else if (b.text || b.bullets.length) {
      panels.push({ block: w.block, start: w.start, end: w.end, text: b.text, keywords: b.keywords, bullets: b.bullets, ...(b.size && b.size !== 1 ? { size: b.size } : {}) });
    }
  });

  const titleSlides = new Set(titleCards.map((t) => t.slide));
  const lengths = input.brollLength ?? {};
  const brolls: BrollWindow[] = coverShortDoctorShots(
    placeBrolls(plan, windows, input.slidesWithMedia, out, total, ctx, input.brollAt ?? {}, lengths, spokenSlots(plan, input.words)).filter((b) => !titleSlides.has(b.slide)),
    lengths,
  );
  const plate =
    input.plate === false
      ? null
      : input.plateAt
        ? platePlacedByHand(input.plateAt, out, format, total)
        : placePlate(plan, format, panels, brolls, titleCards, windows, total, ctx);
  if (!plate && input.plate !== false) ctx.warnings.push("No free moment for the name plate.");
  // The plate stays where the samples put it; Shorts text that would sit under it waits until it closes.
  if (plate && format === "short") makeRoomForPlate(plate, panels, total, !!input.plateAt);
  // Long videos: no subtitles while the plate is up (the long sample's intro has none either).
  if (plate && format === "long") {
    for (let i = panels.length - 1; i >= 0; i--) {
      const p = panels[i];
      if (p.start >= plate.end || p.end <= plate.start) continue;
      if (p.end - plate.end < 0.8) panels.splice(i, 1);
      else p.start = round(plate.end + 0.05);
    }
  }
  if (plate) clearPlate(plate, panels, ctx);
  // The doctor is on screen while the name plate is: b-roll gives way to it.
  if (plate) brollsAroundPlate(plate, brolls, ctx);
  return {
    format,
    duration: round(total),
    segments: segments.map((s) => ({ from: round(s.from), to: round(s.to) })),
    panels: panels.map(roundTimes),
    brolls: brolls.map(roundTimes),
    titleCards: titleCards.map(roundTimes),
    plate: plate && roundTimes(plate),
    warnings: ctx.warnings,
  };
}

function placeBrolls(
  plan: Plan,
  windows: { block: number; start: number; end: number }[],
  withMedia: number[],
  out: (raw: number) => number,
  total: number,
  ctx: Ctx,
  byHand: Record<number, { from: number; to: number }>,
  lengths: Record<number, number>,
  spoken: Map<number, SpokenSlot>,
): BrollWindow[] {
  const have = new Set(withMedia);
  // `min`: shortest this b-roll may be. Slides that share a row ("Slide 1,2,3") split the row's time between them,
  // one after another, so each may be shorter than MIN_BROLL (but at least SHARED_MIN).
  const list: (BrollWindow & { min?: number })[] = [];
  const placed = new Set<number>();
  // Times set in the B-roll tab come first and are kept as they are (only kept inside the film).
  for (const [slide, at] of Object.entries(byHand)) {
    const n = Number(slide);
    if (!have.has(n)) continue;
    const start = Math.max(0, Math.min(out(at.from), total));
    const end = Math.min(total, out(at.to));
    if (end - start < 0.3) {
      ctx.warnings.push(`The times set for slide ${n}'s b-roll fall in a cut part of the recording, so it is not shown.`);
      placed.add(n);
      continue;
    }
    list.push({ slide: n, start, end, byHand: true });
    placed.add(n);
  }
  // Each slide's b-roll shows once, at its first mention: a slide named again later is not repeated.
  for (const w of windows) {
    const slides = plan.blocks[w.block].slides.filter((s) => have.has(s.number) && !placed.has(s.number));
    const untimed = slides.filter((s) => s.from === null);
    slides.forEach((s) => {
      if (placed.has(s.number)) return;
      placed.add(s.number);
      // No times in the planning document: shown when the doctor says it (from the transcript).
      const said = s.from === null ? spoken.get(s.number) : undefined;
      if (said) {
        const start = out(said.from);
        const end = out(said.to);
        if (end - start >= 0.3) {
          list.push({ slide: s.number, start, end, min: Math.min(MIN_BROLL, SPOKEN_MIN), ...(said.cue ? { cue: said.cue } : {}) });
          return;
        }
      }
      if (s.from !== null && s.to !== null) {
        list.push({ slide: s.number, start: out(s.from), end: out(s.to + 1) });
      } else {
        const k = untimed.indexOf(s);
        const part = (w.end - w.start) / untimed.length;
        list.push({
          slide: s.number,
          start: w.start + k * part,
          end: w.start + (k + 1) * part,
          ...(untimed.length > 1 ? { min: Math.min(MIN_BROLL, Math.max(SHARED_MIN, part)) } : {}),
        });
      }
    });
  }
  // B-roll plays in the planning document's order (times set by hand are the editor's choice): one that would come
  // before the slide planned ahead of it waits until that one has started.
  let prev: (typeof list)[number] | null = null;
  for (const b of list) {
    if (b.byHand) continue;
    // Room for the earlier one to stay its shortest allowed time.
    const after = prev ? prev.start + Math.min(prev.min ?? MIN_BROLL, prev.end - prev.start) : -Infinity;
    if (prev && b.start < prev.start) {
      const len = Math.max(b.end - b.start, b.min ?? MIN_BROLL);
      b.start = after;
      b.end = b.start + len;
    }
    prev = b;
  }
  const missing = [...new Set(plan.blocks.flatMap((b) => b.slides.map((s) => s.number)))].filter((n) => !have.has(n));
  if (missing.length) ctx.warnings.push(`No b-roll file for slide ${missing.join(", ")}; skipped.`);
  list.sort((a, b) => a.start - b.start);
  list.forEach((b, i) => {
    const next = list[i + 1];
    const limit = next ? next.start : total;
    if (b.byHand) {
      // Times set by hand stay; a planned b-roll that starts inside one waits for it to end.
      if (next && !next.byHand && next.start < b.end) next.start = Math.min(next.end, b.end);
      if (next?.byHand && next.start < b.end) b.end = next.start;
      return;
    }
    const length = lengths[b.slide];
    const min = Math.min(b.min ?? MIN_BROLL, length ?? Infinity);
    if (b.end - b.start < min) b.end = Math.min(limit, b.start + min);
    if (b.end - b.start < min) b.start = Math.max(i ? list[i - 1].end : 0, b.end - min);
    b.end = Math.min(b.end, limit, total);
    b.min = min;
  });
  // Never longer than the clip: the doctor comes back when the clip ends, instead of the clip starting over.
  for (const b of list) {
    const length = lengths[b.slide];
    if (length === undefined || b.end - b.start <= length + 0.01) continue;
    if (b.byHand) ctx.warnings.push(`Slide ${b.slide}'s clip is only ${length.toFixed(1)} s, so its b-roll ends when the clip does.`);
    b.end = b.start + length;
  }
  return list.filter((b) => b.byHand || b.end - b.start >= (b.min ?? MIN_BROLL) - 0.01).map((b) => ({ slide: b.slide, start: b.start, end: b.end, ...(b.byHand ? { byHand: true } : {}), ...(b.cue ? { cue: b.cue } : {}) }));
}

function placePlate(
  plan: Plan,
  format: Format,
  panels: Panel[],
  brolls: BrollWindow[],
  cards: TitleCard[],
  windows: { block: number; start: number; end: number }[],
  total: number,
  ctx: Ctx,
): { start: number; end: number; pace?: number } | null {
  const want = PLATE[format];
  const intro = windows.find((w) => plan.blocks[w.block].intro);
  const overlaps = (list: { start: number; end: number }[], s: number, e: number) => list.some((x) => x.start < e && x.end > s);

  if (format === "long") {
    // At the intro, unless b-roll is planned there: then the first moment after it with room for the whole plate and
    // no b-roll, so the doctor is on screen with their name and the b-roll still plays. (If there is none, the
    // b-roll gives way to the plate: brollsAroundPlate.)
    const earliest = (intro?.start ?? 0) + 0.7;
    const fits = (s: number) => !overlaps(brolls, s, s + want) && s + want <= (cards.find((c) => c.end > s)?.start ?? total);
    const start = [earliest, ...brolls.map((b) => b.end + 0.1)].filter((s) => s >= earliest).sort((a, b) => a - b).find(fits) ?? earliest;
    const limit = cards.find((c) => c.end > start)?.start ?? total;
    const end = Math.min(start + want, limit - 0.1);
    const full = end - start - PLATE_IN.long - PLATE_OUT.long;
    if (full < 0.5) return null;
    if (full < PLATE_FULL_VIEW - 0.01) ctx.warnings.push(`The name plate is fully visible for only ${full.toFixed(1)} s before the title card; start the title card later.`);
    return { start, end };
  }

  // Shorts: the plate comes when nothing else is on screen (no text, b-roll or title card): the free stretch
  // at or after the "dr intro" row, else the earliest one. A short stretch plays the plate faster.
  const hard = [...brolls, ...cards];
  const quiet = freeStretch([...panels, ...hard], total, intro?.start ?? null);
  if (quiet) return quiet;
  // No free stretch anywhere: the plate goes by the "dr intro" row and text waits for it (makeRoomForPlate).
  const candidates = [
    ...(intro ? [intro.start] : []),
    2,
    ...[...panels, ...brolls].map((x) => x.end + 0.1),
  ].filter((s) => s >= 0 && s + want <= total + 0.01);
  const free = (s: number, len = want) => !overlaps(hard, s, s + len);
  const order = [...new Set(candidates)].sort((a, b) => a - b);
  const clear = order.find((s) => free(s) && !overlaps(panels, s, s + want) && (!intro || s >= intro.start));
  const span = (s: number, len: number) => ({ start: s, end: s + len });
  if (intro && free(intro.start)) return span(intro.start, want);
  if (clear !== undefined) return { start: clear, end: clear + want };
  // Text everywhere: start right after a text panel finishes (later text waits for the plate to close).
  const afterText = panels.map((x) => x.end + 0.1).find((s) => (!intro || s >= intro.start) && free(s, Math.min(want, total - s)) && total - s >= PLATE_IN.short * MIN_PACE + PLATE_OUT.short * MIN_PACE + 2);
  if (afterText !== undefined) {
    const len = Math.min(want, total - afterText);
    const pace = Math.min(1, Math.max(MIN_PACE, (len - PLATE_FULL_VIEW) / (PLATE_IN.short + PLATE_OUT.short)));
    return { ...span(afterText, len), ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
  }
  const any = order.find((s) => free(s));
  if (any !== undefined) return span(any, want);

  // No stretch without b-roll is long enough: use the longest one, playing the opening and closing faster
  // (down to 65 % of their time) so the complete plate still shows for at least 2 s.
  const motion = PLATE_IN.short + PLATE_OUT.short;
  const shortest = motion * MIN_PACE + 2;
  // Prefer the stretch nearest the "dr intro" row (else the earliest); never start inside b-roll.
  const edges = [...new Set([...(intro ? [intro.start] : []), 0, ...hard.map((h) => h.end + 0.05)])].sort((x, y) => x - y);
  const fits = edges
    .filter((s) => !hard.some((h) => h.start <= s && h.end > s))
    .map((s) => ({ start: s, len: Math.min(want, Math.min(total, ...hard.filter((h) => h.start > s).map((h) => h.start)) - s - 0.05) }))
    .filter((f) => f.len >= shortest);
  const best = fits.find((f) => !intro || f.start >= intro.start - 0.01) ?? fits[0];
  if (best) {
    const pace = Math.min(1, Math.max(MIN_PACE, (best.len - PLATE_FULL_VIEW) / motion));
    return { ...span(best.start, best.len), pace: Math.round(pace * 1000) / 1000 };
  }
  const at = intro?.start ?? Math.min(2, Math.max(0, total - want));
  ctx.warnings.push("There is no stretch without b-roll long enough for the name plate, so b-roll is shortened around it.");
  return span(at, Math.min(want, total - at));
}

/**
 * The editor's own plate times (raw seconds) on the edited film. A short span plays the opening and closing
 * faster; anything shorter than the fastest opening and closing plus 1 s is lengthened to that.
 */
function platePlacedByHand(at: { from: number; to: number }, out: (raw: number) => number, format: Format, total: number) {
  const motion = PLATE_IN[format] + PLATE_OUT[format];
  const shortest = motion * MIN_PACE + 1;
  const start = Math.max(0, Math.min(out(at.from), total - shortest));
  const end = Math.min(total, Math.max(out(at.to), start + shortest));
  const pace = Math.min(1, Math.max(MIN_PACE, (end - start - PLATE_FULL_VIEW) / motion));
  return { start: round(start), end: round(end), ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
}

/** Shortest time the complete plate shows (the samples show it ≈ 1.2 s; 2 s is preferred). */
const MIN_FULL_VIEW = 1.2;
/** Fastest the plate may open and close to fit a short text-free stretch (half its normal time). */
const GAP_MIN_PACE = 0.5;

/** A stretch of the film with nothing on screen, sized for the plate; null if none is long enough. */
function freeStretch(busy: { start: number; end: number }[], total: number, intro: number | null) {
  const motion = PLATE_IN.short + PLATE_OUT.short;
  const gaps: { start: number; end: number }[] = [];
  let at = 0;
  for (const b of [...busy].sort((x, y) => x.start - y.start)) {
    if (b.start > at) gaps.push({ start: at, end: b.start });
    at = Math.max(at, b.end);
  }
  if (total > at) gaps.push({ start: at, end: total });
  const fit = (g: { start: number; end: number }, minPace: number, minFull: number) => {
    const start = intro !== null && intro > g.start && intro < g.end ? intro : g.start + 0.05;
    const len = Math.min(PLATE.short, g.end - 0.05 - start);
    return len >= motion * minPace + minFull ? { start, len, minPace } : null;
  };
  // First a stretch with room for the plate at its normal pace (at or after the "dr intro" row, else the
  // earliest); then, in films with text nearly all the way through, the longest text-free stretch, with the
  // plate opening and closing up to twice as fast so it still fits.
  const passes: { minPace: number; minFull: number; pick: "intro" | "longest" }[] = [
    { minPace: MIN_PACE, minFull: 2, pick: "intro" },
    { minPace: MIN_PACE, minFull: MIN_FULL_VIEW, pick: "intro" },
    { minPace: GAP_MIN_PACE, minFull: MIN_FULL_VIEW, pick: "longest" },
  ];
  for (const p of passes) {
    const fits = gaps.map((g) => fit(g, p.minPace, p.minFull)).filter((f): f is { start: number; len: number; minPace: number } => !!f);
    const best =
      p.pick === "longest"
        ? fits.sort((a, b) => b.len - a.len)[0]
        : ((intro !== null ? fits.find((f) => f.start >= intro - 0.5) : undefined) ?? fits[0]);
    if (best) {
      const pace = Math.min(1, Math.max(best.minPace, (best.len - PLATE_FULL_VIEW) / motion));
      return { start: round(best.start), end: round(best.start + best.len), ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
    }
  }
  return null;
}

/** Shortest piece of b-roll kept when the name plate cuts into it. */
const MIN_BROLL_LEFT = 1;

/**
 * B-roll never covers the name plate: the doctor is on screen while their name shows. B-roll that overlaps the plate
 * keeps its longer part outside it (at least MIN_BROLL_LEFT), else it is left out; the editor is told either way.
 */
function brollsAroundPlate(plate: { start: number; end: number }, brolls: BrollWindow[], ctx: Ctx) {
  for (let i = brolls.length - 1; i >= 0; i--) {
    const b = brolls[i];
    if (b.end <= plate.start || b.start >= plate.end) continue;
    const before = plate.start - 0.05 - b.start;
    const after = b.end - (plate.end + 0.05);
    if (Math.max(before, after) < MIN_BROLL_LEFT) {
      brolls.splice(i, 1);
      ctx.warnings.push(`Slide ${b.slide}'s b-roll is left out: it would cover the doctor while the name plate shows.`);
      continue;
    }
    if (before >= after) b.end = round(plate.start - 0.05);
    else b.start = round(plate.end + 0.05);
    ctx.warnings.push(`Slide ${b.slide}'s b-roll is shortened so the doctor is on screen while the name plate shows.`);
  }
}

/** The doctor is never on screen for less than this between two b-rolls: a flash of the doctor looks like a mistake. */
export const MIN_DOCTOR_SHOT = 1.5;

/**
 * Closes a gap shorter than MIN_DOCTOR_SHOT between two b-rolls: each b-roll takes half of it, so the film goes
 * straight from one b-roll to the next (one slide transition instead of two).
 */
export function coverShortDoctorShots(brolls: BrollWindow[], lengths: Record<number, number> = {}): BrollWindow[] {
  const list = [...brolls].sort((a, b) => a.start - b.start).map((b) => ({ ...b }));
  // How much longer a b-roll may get without running past the end of its clip.
  const room = (b: BrollWindow) => (lengths[b.slide] === undefined ? Infinity : Math.max(0, lengths[b.slide] - (b.end - b.start)));
  list.forEach((b, i) => {
    const next = list[i + 1];
    const gap = next ? next.start - b.end : 0;
    // Times set by hand are the editor's choice: their gaps stay. A gap the two clips are too short to cover stays too
    // (a clip is never repeated to fill it).
    if (!(gap > 0 && gap < MIN_DOCTOR_SHOT) || b.byHand || next.byHand || room(b) + room(next) < gap) return;
    const fromNext = Math.min(room(next), Math.max(gap / 2, gap - room(b)));
    next.start = round(next.start - fromNext);
    b.end = next.start;
  });
  return list;
}

/**
 * Last check: no text on screen while the name plate is. Text that still overlaps it keeps the part outside the
 * plate (after it, else before it) if at least 0.3 s long, else it is left out and the editor is told.
 */
function clearPlate(plate: { start: number; end: number }, panels: Panel[], ctx: Ctx) {
  panels.sort((a, b) => a.start - b.start);
  for (let i = panels.length - 1; i >= 0; i--) {
    const p = panels[i];
    if (p.start >= plate.end || p.end <= plate.start) continue;
    if (p.end - (plate.end + 0.05) >= 0.3) p.start = round(plate.end + 0.05);
    else if (plate.start - 0.05 - p.start >= 0.3) p.end = round(plate.start - 0.05);
    else {
      panels.splice(i, 1);
      ctx.warnings.push(`“${p.text.slice(0, 40)}” is left out: it would be on screen with the name plate. Move the plate or the text if it should show.`);
    }
  }
  // Text that waited for the plate must not run into the text after it.
  for (let i = panels.length - 1; i >= 0; i--) {
    const next = panels[i + 1];
    if (next && panels[i].end > next.start - 0.05) panels[i].end = round(next.start - 0.05);
    if (panels[i].end - panels[i].start < 0.3) {
      ctx.warnings.push(`“${panels[i].text.slice(0, 40)}” is left out: after waiting for the name plate there is no time left for it.`);
      panels.splice(i, 1);
    }
  }
}

const MIN_TEXT_AFTER_PLATE = 1.2;

/** `fixed`: the editor set the plate's times, so only the text moves. */
function makeRoomForPlate(plate: { start: number; end: number; pace?: number }, panels: Panel[], total: number, fixed = false) {
  const motion = PLATE_IN.short + PLATE_OUT.short;
  const shortest = motion * MIN_PACE + 2;
  const first = panels.find((p) => p.end > plate.start && p.start < plate.end);
  // If waiting would leave the first text too little time, end the plate sooner (it still shows 2 s complete).
  if (!fixed && first && first.end - plate.end - 0.05 < MIN_TEXT_AFTER_PLATE) {
    const end = Math.max(plate.start + shortest, first.end - MIN_TEXT_AFTER_PLATE - 0.05);
    if (end < plate.end) {
      const len = end - plate.start;
      plate.end = end;
      plate.pace = Math.round(Math.min(plate.pace ?? 1, Math.max(MIN_PACE, (len - 2) / motion)) * 1000) / 1000;
    }
  }
  panels.forEach((p, i) => {
    if (p.start >= plate.end || p.end <= plate.start) return;
    const next = panels[i + 1];
    const start = plate.end + 0.05;
    const end = Math.max(p.end, Math.min(start + MIN_TEXT_AFTER_PLATE, next ? next.start - 0.05 : total));
    // Text with no room after the plate is trimmed or left out by clearPlate.
    if (end - start >= 0.3) {
      p.start = start;
      p.end = end;
    }
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const roundTimes = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: round(x.start), end: round(x.end) });
