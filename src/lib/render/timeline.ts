import type { Pause } from "@/lib/media/audio";
import type { Word } from "@/lib/media/transcribe";
import { alignHeadings, alignSpan, alignStart, weakHeading } from "./align";
import { spokenSlots, SPOKEN_MIN, type SpokenSlot } from "./spoken-brolls";
import { lastThanks, settleThanks } from "./thanks";
import { applyTidy, findTidyCuts, possibleRetakes, settleWords, type OtherStretch } from "./tidy";
import type { Plan } from "@/lib/plan/types";
import type { CaptionPhrase } from "./bgcut";
import type { GuardClip } from "./guard";
import type { Zoom } from "./zooms";
import { slideTimes } from "./transitions";
import type { Caption, MythCard } from "./myth";

import type { QuestionSpan, QuestionVoice } from "./ask-expert";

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
  /** Shorts: the word (from 0) the second line starts from, chosen by the editor; absent = automatic. */
  breakAt?: number;
};

/**
 * `byHand`: the editor set this b-roll's times in the B-roll tab. `cue`: the words the doctor says when it appears
 * (for slides the planning document gives no times of their own).
 */
export type BrollWindow = { slide: number; start: number; end: number; byHand?: boolean; cue?: string };
/** `keywords`: the title's bold words in the planning document, drawn in red. */
export type TitleCard = { block: number; text: string; keywords?: string[]; slide: number | null; start: number; end: number };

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
  /**
   * How `captions` look: Myth vs Fact's (default), the patient testimonial's, the long patient testimonial's
   * (testimonial.ts), the long testimonial told by the doctor (doctor-story.ts) or the Guard of Honour's (guard.ts).
   */
  captionStyle?: "testimonial" | "testimonial-long" | "story-long" | "guard";
  /** Normal Shorts: each text belongs to one shot and moves with it in the transition (film.ts). */
  textInShot?: boolean;
  /** Normal Shorts: all white with the bold words yellow, instead of a white and a yellow line (layouts.ts ShortTextColours). */
  textColours?: "keywords";
  /** Guard of Honour: every join, and the end screen, is a dissolve this long (seconds); the clips it is made of. */
  dissolve?: number;
  guard?: { clips: GuardClip[] };
  /** Long patient testimonial: when the patient's card is up (film seconds). */
  patientCard?: { start: number; end: number } | null;
  /** BG cut: where the doctor is zoomed in on (zooms.ts). */
  zooms?: Zoom[];
  /** BG cut: word-by-word captions (bgcut.ts). */
  phrases?: CaptionPhrase[];
  /**
   * Ask the Expert (ask-expert.ts): the question's shot (film seconds), where the doctor is not heard and the question
   * voice plays its speech (`voice`, seconds of its file; absent: no voice yet, the recording is heard).
   */
  question?: { start: number; end: number; voice?: { from: number; to: number } };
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

/** Asking the crew before the talk begins ("Can I start?", "Are we rolling?"); words as said, lower case. */
const OPENING_CUES: string[][] = [
  ...["can", "shall", "should", "may"].flatMap((m) => ["i", "we"].flatMap((p) => ["start", "begin"].map((v) => [m, p, v]))),
  ["are", "we", "rolling"], ["are", "we", "recording"], ["is", "it", "recording"], ["is", "it", "rolling"],
  ["am", "i", "audible"], ["is", "it", "audible"], ["ready", "to", "start"], ["ready", "to", "begin"], ["shall", "we", "go"],
];
/** How far into the speech such a question still counts as the opening (seconds). */
const OPENING_WITHIN = 20;

/**
 * Where the video starts when the speaker opens by asking the crew ("Can I start?", "Shall I begin now, sir?"): the
 * next word after that sentence (its full stop or question mark, at most six more words), when it is said in the
 * first 20 s of the kept speech and something follows. Null otherwise. Raw seconds.
 */
export function openingCue(words: Word[], segments: { from: number; to: number }[]): number | null {
  const kept = words.filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  if (kept.length < 4) return null;
  const bare = (t: string) => t.toLowerCase().replace(/[^a-z]/g, "");
  const said = kept.map((w) => bare(w.text));
  const first = kept[0].start;
  let end = -1;
  for (let i = 0; i < kept.length && kept[i].start - first <= OPENING_WITHIN; i++) {
    const cue = OPENING_CUES.find((c) => c.every((t, k) => said[i + k] === t));
    if (!cue) continue;
    // To the end of that sentence.
    let j = i + cue.length - 1;
    while (j + 1 < kept.length && j - (i + cue.length - 1) < 6 && !/[.!?]$/.test(kept[j].text)) j++;
    end = j;
  }
  if (end < 0) return null;
  // A short answer to it ("Yes.", "Okay, go ahead.") goes too.
  const ANSWER = /^(yes|yeah|yep|ok|okay|sure|go|ahead|start|please|fine|haan|ji|right|alright)$/;
  for (let j = end + 1; j < kept.length && j - end <= 4 && ANSWER.test(said[j]); j++) if (/[.!?]$/.test(kept[j].text)) end = j;
  if (end >= kept.length - 1) return null;
  return Math.max(kept[end].end + 0.05, kept[end + 1].start - 0.15);
}

/** Of the kept speech, the share at the end where a "Thank you" ends the video (earlier, it thanks someone mid-talk). */
const THANKS_IN_LAST = 1 / 3;
/** Talk to the crew after a goodbye lasts no longer than this (seconds). */
const THANKS_FOLLOWED = 10;
/** Left after "Thank you" before the cut: a breath, not the next words. */
const THANKS_TAIL = 0.15;

const SENTENCE = /[.!?।]$/;

/**
 * Where the video ends when the speaker closes with a thank-you (2026-12-16, every type of video): just after its last
 * saying, when that comes in the last third of the kept speech. What follows it goes, words or silence. The rest of its
 * sentence stays ("Thank you so much for watching"). Null otherwise. Raw seconds.
 */
export function closingThanks(words: Word[], segments: { from: number; to: number }[], pauses: Pause[] = []): number | null {
  const kept = settleThanks(words, pauses).filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  if (kept.length < 4) return null;
  const at = lastThanks(kept, pauses);
  if (at < 0) return null;
  let end = at;
  while (end + 1 < kept.length && !SENTENCE.test(kept[end].text) && kept[end + 1].start - kept[end].end < 0.4) end++;
  // Runs on into a long sentence: not a goodbye.
  if (end - at > 14) return null;
  const first = kept[0].start;
  const last = kept.at(-1)!.end;
  const w = kept[end];
  // In the last third; or, after a short talk, in its second half with only a few seconds of other talk to follow.
  if (w.end < last - (last - first) * THANKS_IN_LAST && !(w.end > (first + last) / 2 && last - w.end <= THANKS_FOLLOWED)) return null;
  // A word not lined up with the sound ends where the sound does.
  const quiet = w.aligned ? undefined : pauses.find((p) => p.end - p.start >= 0.25 && p.start >= w.start + 0.15 && p.start <= w.end + 1);
  if (quiet) return Math.min(quiet.start + THANKS_TAIL, quiet.end);
  return end + 1 < kept.length ? Math.max(w.end, Math.min(w.end + THANKS_TAIL, kept[end + 1].start - 0.05)) : w.end + THANKS_TAIL;
}

/** The silence at a film's end: what is left after the last word, the shortest one cut, and how much sound in it is noise. */
const LAST = { tail: 0.3, pause: 0.4, noise: 1 };

/**
 * The film ends when the speaker does (2026-12-16, every type of video): the silence after the last word is cut, with
 * anything in it that is not speech (a chair, a click: under a second of sound and no word). A planned end, the end of
 * the recording or cuts made by hand used to leave it in: 2.7 s of a doctor sitting still.
 */
export function endWithSpeech(segments: Segment[], words: Word[] | null | undefined, pauses: Pause[]): Segment[] {
  const last = segments.at(-1);
  if (!last) return segments;
  const said = (words ?? []).filter(
    (w) => w.text.trim() && segments.some((s) => w.start >= s.from && w.start < s.to) && !pauses.some((p) => p.end - p.start >= 1 && w.start > p.start + 0.1 && w.end < p.end - 0.1),
  );
  // A translation's words are only near where they are said: then nothing but silence goes.
  const rough = !said.length || said.slice(-20).some((w) => w.translated || w.lang);
  const loud = (from: number) =>
    segments.reduce((sum, s) => {
      const a = Math.max(s.from, from);
      return s.to <= a ? sum : sum + s.to - a - pauses.reduce((q, p) => q + Math.max(0, Math.min(s.to, p.end) - Math.max(a, p.start)), 0);
    }, 0);
  const stop = pauses.find(
    (p) => p.end - p.start >= LAST.pause && p.start > segments[0].from + 1 && p.start < last.to && loud(p.start) < (rough ? 0.1 : LAST.noise) && (rough || !said.some((w) => w.start >= p.start - 0.02)),
  );
  if (!stop) return segments;
  const end = Math.round(Math.min(stop.start + LAST.tail, stop.end) * 1000) / 1000;
  const kept = segments.flatMap((s) => (s.from >= end ? [] : [{ ...s, to: Math.min(s.to, end) }])).filter((s) => s.to - s.from > 0.05);
  return kept.length ? kept : segments;
}

/** How far on a sentence is followed to its end (seconds), and what is left after it. */
const FINISH = { reach: 8, tail: 0.3 };

/**
 * An end time moved on until the speaker has finished the sentence being said there (2026-12-16: an end typed as 2:42
 * cut the last word, said until 2:42.5). With an English transcript, to the sentence's full stop; else to the
 * pause that ends it. Never earlier than `t`, nor past `limit` (the next question, or someone else speaking).
 */
export function finishSentence(t: number, words: Word[] | null | undefined, pauses: Pause[], duration: number, limit = Infinity): number {
  const most = Math.max(t, Math.min(limit, duration, t + FINISH.reach));
  const capped = (v: number) => Math.round(Math.max(t, Math.min(v, most)) * 1000) / 1000;
  const settled = (p: Pause) => p.start + Math.min(FINISH.tail, (p.end - p.start) / 2);
  // Already in the pause after a sentence.
  if (pauses.some((p) => p.end - p.start >= SENTENCE_END && t >= p.start - 0.02 && t <= p.end)) return t;
  if (words?.some((w) => !w.translated && !w.lang)) {
    let i = -1;
    while (i + 1 < words.length && words[i + 1].start < t - 0.05) i++;
    if (i >= 0) {
      for (let k = i; k < words.length && words[k].start < most && (k === i || words[k].start - words[k - 1].end < SENTENCE_END); k++)
        if (SENTENCE.test(words[k].text)) return capped(Math.min(words[k].end + 0.25, Math.max(words[k].end, (words[k + 1]?.start ?? Infinity) - 0.05)));
    }
  }
  const after = pauses.filter((p) => p.start >= t - 0.02 && p.start <= most);
  const stop = after.find((p) => p.end - p.start >= SENTENCE_END) ?? after.find((p) => p.end - p.start >= 0.25);
  if (stop) return capped(settled(stop));
  // In a breath, or talking on without one: the time as given, unless something stops the speech first.
  return duration <= most ? capped(duration) : limit <= most ? capped(limit) : t;
}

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

/** Where the speech starts and ends, from the pauses (the silence before the first word and after the last). */
function speechBounds(ctx: Ctx) {
  const lastPause = ctx.pauses.at(-1);
  return { first: ctx.pauses[0]?.start === 0 ? ctx.pauses[0].end : 0, last: lastPause && lastPause.end >= ctx.duration - 0.05 ? lastPause.start : ctx.duration };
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

  const start = plan.start?.exact ? plan.start.time : plan.start ? snapIn(ctx, plan.start.time, `Start ${fmt(plan.start.time)}`) : Math.max(0, firstSpeech - EDGE);
  const end = plan.end ? snapOut(ctx, plan.end.time, `End ${fmt(plan.end.time)}`) : Math.min(ctx.duration, lastSpeech + 0.3);
  let keep: Segment[] = [{ from: start, to: Math.max(start, end) }];
  for (const c of plan.cuts) {
    const why = `Cut ${fmt(c.from)}–${fmt(c.to)}`;
    keep = subtract(keep, { from: snapOut(ctx, c.from - 1, why), to: snapIn(ctx, c.to + 1, why) });
  }
  return mergeSegments(keep);
}

/**
 * Times for the planning document's lines that have a problem (Block.noEnd: "0:29–0:29", an end before the start, or
 * only a start), for every type of video (2026-12-11): from the transcript, where the line's words start and finish
 * being said, when they are found near its time. Otherwise (no transcript, or not said) it runs to the next line's
 * time; the last line, to the document's end, else to the end of the recording.
 */
export function fillEnds(plan: Plan, words: Word[] | null | undefined, duration: number): Plan {
  if (!plan.blocks.some((b) => b.noEnd)) return plan;
  const blocks = plan.blocks.map((b, i) => {
    if (!b.noEnd) return b;
    if (words?.length && b.text) {
      const span = alignSpan(words, b.text, b.from);
      if (span) return { ...b, from: span.start, to: span.end };
    }
    const next = plan.blocks.slice(i + 1).find((n) => n.from > b.from + 0.05)?.from ?? (plan.end && plan.end.time > b.from ? plan.end.time : duration);
    return { ...b, to: next > b.from ? next : null };
  });
  return { ...plan, blocks };
}

/**
 * Where the video starts and ends when the planning document has no Start or End line (2026-12-11): Shorts (a
 * planning table) from the first line's time to the last line's end ("0:00–0:03 … 0:51–0:58": 0:00 to 0:58);
 * BG cut and long videos (`fromWords`) from the first word said to the last, from the transcript. Either is snapped
 * into the pause around it as the document's own markers are. Without lines or a transcript: from the first speech to
 * the last, as before. Used only where it takes something away: a bound within TRIM_MIN of where the speech starts or
 * ends is left to the speech (cutting continuous speech there could clip a word for nothing).
 */
export const TRIM_MIN = 1.5;
/** A heading stays this long after its point has been said (seconds). */
export const HEADING_HOLD = 0.5;
/**
 * Time to read a heading (2026-12-14: "Surgery Can Shorten the Elongated Bone" for 1.5 s could not be read): 1.2 s and
 * 0.3 s a word, at least 2 s. A heading is on screen at least this long (unless the next one comes first).
 */
export const readTime = (text: string) => Math.max(2, 1.2 + 0.3 * text.trim().split(/\s+/).filter(Boolean).length);
/** Longest a heading whose words were not heard stays, waiting for the next one (seconds). */
export const HEADING_MAX_UNHEARD = 8;
/**
 * When each slide's b-roll plays, for slides with no times of their own (2026-12-14): a slide with a label of its own
 * ("Slide 4 (glucose meter)") when the label is said (spoken-brolls.ts); else, on a line whose heading was heard,
 * while that line's point is said (headingTimes), the same moment as its text, so text and b-roll come and go together.
 * Before, the b-roll of such lines followed a separate match of the line's words and came seconds before or after its
 * text (Eagle syndrome Short: slide 4 at 31.4 s, its point at 34.6 s).
 */
function brollSlots(plan: Plan, words: Word[] | null | undefined, headingAt: ({ at: number; end?: number } | null)[] | null): Map<number, SpokenSlot> {
  const slots = spokenSlots(plan, words);
  if (!headingAt) return slots;
  plan.blocks.forEach((b, i) => {
    const h = headingAt[i];
    if (!h) return;
    // Not a slide already timed to its own word (its label, or an item the line lists: "Obesity, Diabetes and Heart").
    // (A whole heading taken as a one-item list is not such a word: the heading's own time is better.)
    // Nor is one of the things a row lists its only picture's word: "Stones And Infections Can Cause Bleeding" with one
    // slide shows it with the row, not at "infection" (2026-12-21; the text went with it, 2 s late).
    const ownWord = (n: number) => {
      if (b.slides.length < 2) return false;
      const cue = slots.get(n)?.cue;
      return !!cue && cue.trim().toLowerCase() !== b.text.trim().toLowerCase();
    };
    const untimed = b.slides.filter((s) => s.from === null && !s.label && !ownWord(s.number));
    // As long as its text: until the point has been said, and at least the time to read the heading.
    // A heading only placed by its neighbours: its picture comes with its text all the same (2026-12-21), for its planned
    // length, until the next heading.
    const next = headingAt.slice(i + 1).find((x) => x)?.at ?? Infinity;
    const said = h.end !== undefined ? h.end + HEADING_HOLD : Math.min(next, h.at + Math.max(3, (b.to ?? b.from) - b.from));
    const part = (Math.max(said, h.at + readTime(b.text)) - h.at) / Math.max(1, untimed.length);
    untimed.forEach((s, k) => slots.set(s.number, { from: h.at + k * part, to: h.at + (k + 1) * part, cue: null }));
  });
  return slots;
}

/**
 * When each Shorts heading is said (2026-12-11, the user's rule: the text comes as the doctor says it). All headings
 * are matched to the transcript together and in order (align.ts alignHeadings). A heading whose words are not heard
 * (an editor's paraphrase, or a talk in Hindi transcribed in English) is moved by the drift measured at the matched
 * headings around it: a planning document's times run late or early by a few seconds for a stretch (the jaundice
 * Short's ran 3–6 s behind the speech), so its planned time shifted by its neighbours' drift (in between, in
 * proportion) is nearer than the planned time; it stays between them. Null for blocks that are not headings.
 */
export function headingTimes(plan: Plan, words: Word[]): ({ at: number; end?: number } | null)[] {
  const idx = plan.blocks.map((b, i) => (b.text && !b.titleCard ? i : -1)).filter((i) => i >= 0);
  const found = alignHeadings(words, idx.map((i) => ({ text: plan.blocks[i].text, planned: plan.blocks[i].from })));
  const anchors = idx.flatMap((i, k) => (found[k] === null ? [] : [{ k, planned: plan.blocks[i].from, at: found[k]!.at, drift: found[k]!.at - plan.blocks[i].from }]));
  const out: ({ at: number; end?: number } | null)[] = plan.blocks.map(() => null);
  // Where a phrase starts: the first word, or one after ",.;:?!" or a pause (unheard headings go there, not mid-phrase).
  const phraseStarts = words.filter((w, j) => j === 0 || /[,.;:?!]$/.test(words[j - 1].text.trim()) || w.start - words[j - 1].end >= PHRASE_PAUSE).map((w) => w.start);
  let prevAt = -Infinity;
  idx.forEach((i, k) => {
    if (found[k] !== null) {
      const f = found[k]!;
      out[i] = { at: f.at, end: f.end };
      prevAt = f.at;
      return;
    }
    if (!anchors.length) return;
    const before = [...anchors].reverse().find((a) => a.k < k);
    const after = anchors.find((a) => a.k > k);
    const planned = plan.blocks[i].from;
    const drift =
      before && after
        ? before.drift + ((after.drift - before.drift) * (planned - before.planned)) / Math.max(0.001, after.planned - before.planned)
        : (before ?? after)!.drift;
    // Not while the heading before is still being said: from the first phrase after its own words (2026-12-18: the
    // sleep Short's "Engage Yourself In Relaxing Hobbies" came during "do mindful activities", the point before).
    const saidBefore = before ? found[before.k]!.said : -Infinity;
    const afterBefore = phraseStarts.find((t) => t >= saidBefore - 0.01);
    let lo = Math.max(before ? before.at + 0.5 : 0, prevAt + 0.5);
    const hi = after ? after.at - 0.5 : Infinity;
    if (afterBefore !== undefined && afterBefore <= hi) lo = Math.max(lo, afterBefore);
    let at = lo <= hi ? Math.min(hi, Math.max(lo, planned + drift)) : planned;
    // By the few of its words that are said there, when any is; else by the guess alone.
    const weak = weakHeading(words, plan.blocks[i].text, planned + drift, Math.max(saidBefore, prevAt + 0.5, 0), hi);
    if (weak !== null) {
      out[i] = weak;
      prevAt = weak.at;
      return;
    }
    // At the start of the phrase it falls in or the next (2026-12-18: "Avoid Screens Before Bedtime", guessed 1.7 s
    // early in "get involved in a hobby", belongs with "Number two, stop using your mobile phone").
    const next = phraseStarts.find((t) => t >= at - 0.15);
    if (next !== undefined && next <= Math.min(hi, at + PHRASE_REACH)) at = Math.max(at, next);
    out[i] = { at };
    prevAt = at;
  });
  // A heard heading straight after an unheard one waits until that one can be read, while its own point is still being
  // said: the two are often one point said once ("Avoid Screens…" then "Stop Screen Use…" for "stop using your phone…").
  idx.forEach((i, k) => {
    const cur = out[i];
    const nextI = idx[k + 1];
    const next = nextI === undefined ? null : out[nextI];
    if (!cur || found[k] !== null || !next || next.end === undefined) return;
    const wait = cur.at + readTime(plan.blocks[i].text);
    const after = idx.slice(k + 2).map((j) => out[j]?.at).find((t) => t !== undefined) ?? Infinity;
    if (next.at < wait && wait <= next.end - 1 && wait < after - 0.5) next.at = wait;
  });
  return out;
}

/** A gap in speech this long starts a new phrase (seconds). */
const PHRASE_PAUSE = 0.5;
/** How far on an unheard heading may move to reach the start of a phrase (seconds). */
const PHRASE_REACH = 2.5;

/** Words that carry a subject ("styloid", "bone", "surgery"), not "the", "very", "this". */
const TOPIC_STOP = new Set(["that", "this", "they", "them", "there", "their", "these", "those", "have", "with", "your", "what", "when", "which", "will", "very", "also", "then", "than", "from", "into", "about", "because", "would", "could", "should", "some", "more", "most", "much", "many", "only", "just", "like", "it's", "it’s", "here", "where", "does", "doesn't", "don't", "can't", "cannot", "been", "being", "were", "okay", "thank", "thanks", "today", "going", "know", "really"]);
const topicWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9'\s-]/g, " ").split(/[\s-]+/).filter((w) => w.length >= 4 && !TOPIC_STOP.has(w));
const sameWord = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));

/**
 * Where the doctor stops talking about the subject after the planning document's last line (raw seconds), when that
 * line gives only its start (2026-12-11: "00:40" is not the end of an Eagle syndrome Short whose doctor goes on
 * explaining the surgery). From that line on, sentence by sentence (a sentence ends at ".?!" or a pause of 0.8 s): a
 * sentence that uses a word of the document's lines or title, or follows straight on (under a second) from one that
 * did, is kept. It stops at a pause of over 2.5 s before talk that is not about it, or at a second take: a sentence
 * that says the first line again. Null without words after the line.
 */
/** How many of `a`'s words appear in `b` in the same order (longest common subsequence). */
function inOrder(a: string[], b: string[]): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length];
}

export function talkEnd(plan: Plan, words: Word[], from: number): number | null {
  const topic = [...new Set([plan.title ?? "", plan.topic ?? "", ...plan.blocks.map((b) => b.text)].flatMap(topicWords))];
  // The doctor's own opening words (after the first line's time): a second take says them again. Not the first line's
  // words alone: "maybe it can be an Eagle syndrome" near the end names the topic without starting again.
  const firstAt = plan.blocks.reduce((a, b) => (b.from < a.from ? b : a)).from;
  const opening = words.filter((w) => w.start >= firstAt - 0.5 && w.start < from - 5).slice(0, 12).map((w) => w.text.toLowerCase().replace(/[^a-z0-9']/g, "")).filter((w) => w.length >= 2 && w !== "start");
  const after = words.filter((w) => w.start >= from - 0.5 && w.text.trim());
  if (!after.length) return null;
  const sentences: Word[][] = [[]];
  for (const [i, w] of after.entries()) {
    const prev = after[i - 1];
    if (prev && sentences.at(-1)!.length && (/[.?!]$/.test(prev.text) || w.start - prev.end >= 0.8)) sentences.push([]);
    sentences.at(-1)!.push(w);
  }
  let end: number | null = null;
  let prevEnd = from;
  for (const s of sentences) {
    const said = s.flatMap((w) => topicWords(w.text));
    const related = said.some((w) => topic.some((t) => sameWord(t, w)));
    const gap = s[0].start - prevEnd;
    // The opening said again: a second take starts here.
    // In order: at least 6 of the opening's first 8 words, in that order, in the sentence's first 20.
    const plainSaid = s.slice(0, 20).map((w) => w.text.toLowerCase().replace(/[^a-z0-9']/g, ""));
    const again = opening.length >= 6 && inOrder(opening.slice(0, 8), plainSaid) >= 6;
    if (again) break;
    if (related || (end !== null && gap < 1)) {
      end = s.at(-1)!.end;
      prevEnd = end;
      continue;
    }
    if (gap > 2.5 || end !== null) break;
  }
  return end;
}

export function withBounds(plan: Plan, words: Word[] | null | undefined, fromWords: boolean, speech: { first: number; last: number }): Plan {
  if (plan.start && plan.end) return plan;
  let first: number | null = null;
  let last: number | null = null;
  if (fromWords) {
    const said = (words ?? []).filter((w) => w.text.trim());
    if (said.length) [first, last] = [said[0].start, said.at(-1)!.end];
    // A translation's last words may end before the speech does: the sound tells.
    if (said.length && (said.at(-1)!.translated || said.at(-1)!.lang)) last = speech.last;
  } else if (plan.mode === "table" && plan.blocks.length) {
    first = Math.min(...plan.blocks.map((b) => b.from));
    const lastBlock = plan.blocks.reduce((a, b) => (b.from >= a.from ? b : a));
    // The last line gives only its start ("00:40 Surgery Can Shorten the Elongated Bone"): the video does not end
    // there; it runs while the doctor keeps talking about the subject (talkEnd), else to the end of the speech.
    last = lastBlock.to !== null ? Math.max(...plan.blocks.map((b) => b.to ?? b.from)) : words?.length ? talkEnd(plan, words, lastBlock.from) : null;
    if (last === null) return { ...plan, start: plan.start ?? (first > speech.first + TRIM_MIN ? { time: first, cue: null } : null) };
  }
  if (first === null || last === null || last <= first) return plan;
  return {
    ...plan,
    start: plan.start ?? (first > speech.first + TRIM_MIN ? { time: first, cue: null } : null),
    end: plan.end ?? (last < speech.last - TRIM_MIN ? { time: last, cue: null } : null),
  };
}

/**
 * closingThanks in the words as spoken (Hindi or Marathi, when written), else in the transcript. `byHand`: the cuts were
 * made by hand, so only silence after the thank-you goes, never words.
 */
export function thanksEnd(segments: Segment[], said: { words?: Word[] | null; spoken?: Word[] | null; pauses: Pause[] }, byHand: boolean): number | null {
  for (const words of [said.spoken, said.words]) {
    const end = words?.length ? closingThanks(words, segments, said.pauses) : null;
    if (end === null) continue;
    const after = words!.some((w) => w.start >= end - 0.05 && segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
    return byHand && after ? null : end;
  }
  return null;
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
  /** Where only someone off camera is heard: cut with the tidying. */
  others?: OtherStretch[];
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
  /** The same speech written in Hindi or Marathi, when it has been: a closing thank-you is looked for there first. */
  spoken?: Word[] | null;
  /** Take out long pauses, fillers, repeats and false starts found in the transcript (default on). */
  tidy?: boolean;
  /** False: no name plate (Myth vs Fact introduces the doctor on its own card). */
  plate?: boolean;
  /** Also cut like, so, you know, basically, actually, kind of (tidy.ts EXTRA_WORDS). */
  extraFillers?: boolean;
  /** Cut every pause down to a breath (tidy.ts tightPauses). */
  tightPauses?: boolean;
  /**
   * Where the video starts and ends without Start and End lines: from the transcript, the first word said to the last
   * (BG cut, long videos: the default for long); else from the first planning line to the last (Shorts). See withBounds.
   */
  endsFromWords?: boolean;
  /** False: Shorts headings stay at their planned times instead of when they are said (see headingTimes). */
  alignHeadings?: boolean;
  /** Normal Shorts: each text in one shot, going with it at the cut (textInOneShot). */
  textInShot?: boolean;
  /** Ask the Expert: the question's shot, kept whole, and the voice that reads it (ask-expert.ts). */
  question?: { span: QuestionSpan; voice: QuestionVoice | null } | null;
}): Timeline {
  const { format } = input;
  if (input.words?.length) input = { ...input, words: settleWords(input.words, input.pauses) };
  const plan = fillEnds(input.plan, input.words, input.duration);
  const ctx: Ctx = { pauses: input.pauses, duration: input.duration, warnings: [] };
  const q = input.question?.span ?? null;
  // Saved cuts keep their small gaps: a tidy cut of a filler can be a fifth of a second.
  let segments = input.segments?.length ? mergeSegments(input.segments, 0.05) : keptSegments(withBounds(plan, input.words, input.endsFromWords ?? format === "long", speechBounds(ctx)), ctx);
  // Cuts chosen by hand already include (or deliberately restore) the tidy cuts.
  if (!input.segments?.length && input.tidy !== false && input.words?.length)
    segments = applyTidy(
      segments,
      // Nothing is cut inside the question's shot: the voice plays over all of it.
      findTidyCuts(input.words, input.pauses, segments, { extraFillers: input.extraFillers, tightPauses: input.tightPauses, others: input.others }).filter(
        (c) => !q || c.to <= q.from || c.from >= q.to,
      ),
    );
  // "Can I start?" at the beginning is not part of the video: up to the end of that sentence is cut. Not over cuts
  // made by hand.
  if (!input.segments?.length && input.words?.length) {
    const start = openingCue(input.words, segments);
    if (start !== null && !(q && start > q.from)) {
      const begun = segments.flatMap((s) => (s.to <= start ? [] : [{ ...s, from: Math.max(s.from, start) }])).filter((s) => s.to - s.from > 0.05);
      if (begun.length) segments = begun;
    }
  }
  // "Thank you" at the end is the end: what comes after it (talk to the crew, silence) is cut. Words put back after it by
  // hand stay.
  if (input.words?.length || input.spoken?.length) {
    const end = thanksEnd(segments, input, !!input.segments?.length);
    if (end !== null) {
      const ended = segments.flatMap((s) => (s.from >= end ? [] : [{ ...s, to: Math.min(s.to, end) }])).filter((s) => s.to - s.from > 0.05);
      if (ended.length) segments = ended;
    }
  }
  // Start and end (the planning document's, or set by the editor): nothing before or after, for every type. A planning
  // table's kept parts already start in the pause before the start and end after the end's words (keptSegments);
  // a long-video script's parts and cuts made by hand are trimmed here.
  if ((plan.start || plan.end) && (input.segments?.length || plan.mode === "script")) {
    const from = plan.start?.time ?? 0;
    // Never in the middle of a sentence, as when there are no cuts by hand.
    const to = plan.end ? finishSentence(plan.end.time, input.words, ctx.pauses, ctx.duration) : Infinity;
    const inRange = segments.flatMap((x) => (x.to <= from || x.from >= to ? [] : [{ ...x, from: Math.max(x.from, from), to: Math.min(x.to, to) }])).filter((x) => x.to - x.from > 0.05);
    if (inRange.length) segments = inRange;
    else ctx.warnings.push(`Nothing of the recording is between the start (${fmt(from)}) and the end${Number.isFinite(to) ? ` (${fmt(to)})` : ""}: check them.`);
  }
  segments = endWithSpeech(segments, input.words, ctx.pauses);
  if (q) segments = withQuestion(segments, q, ctx, input.plan.blocks.slice(0, q.block).some((b) => b.from < q.from));
  // Two finished sentences that open alike: never cut automatically, listed for the editor to decide.
  if (input.words?.length)
    for (const r of possibleRetakes(input.words, segments))
      ctx.warnings.push(`Possible retake at ${fmt(r.at)}: “${r.first}” then “${r.second}”. Listen in the Cuts tab and cut the one to drop.`);
  const total = segments.reduce((s, x) => s + x.to - x.from, 0);
  const out = (raw: number) => toOutput(segments, raw);
  const inside = (raw: number) => segments.some((s) => raw >= s.from - 0.01 && raw <= s.to + 0.01);

  const panels: Panel[] = [];
  const titleCards: TitleCard[] = [];
  const windows: { block: number; start: number; end: number }[] = [];
  let prevRaw = -Infinity;
  // Shorts headings, all together: when each is said (headingTimes).
  const headingAt = plan.mode !== "script" && input.words?.length && input.alignHeadings !== false ? headingTimes(plan, input.words) : null;
  plan.blocks.forEach((b, i) => {
    // Text only looks close to its planned time, so it never jumps onto the next point.
    // Subtitles (a script of what is said) start when their words are said, found in the transcript. Shorts headings
    // too (2026-12-11, the user's rule: the text comes as the doctor says it): see headingTimes.
    const said =
      input.words?.length && !b.titleCard && b.text ? (plan.mode === "script" ? alignStart(input.words, b.text, b.from) : (headingAt?.[i]?.at ?? null)) : null;
    // A subtitle's words said after its planned end are another passage; a heading is said where it is said. Nor does
    // a subtitle start before the line planned before it has ended (2026-12-14: "These risk factors include …" was
    // found 2 s early in "… certain risk factors …", the end of the line before, which then had no time).
    const prevTo = plan.mode === "script" ? plan.blocks.slice(0, i).reverse().find((p) => p.text && !p.titleCard)?.to : null;
    const from =
      said !== null && (b.to === null || said < b.to || plan.mode !== "script") && (prevTo === null || prevTo === undefined || said >= prevTo - 0.5) ? said : b.from;
    let rawStart = snapIn(ctx, from, undefined, [0.8]);
    // Two blocks must not snap onto the same pause.
    if (rawStart <= prevRaw + 0.2) rawStart = Math.max(from, prevRaw + 0.2);
    prevRaw = rawStart;
    // Long videos: a subtitle ends when its last words are said, when they are found (align.ts alignSpan).
    const spokenEnd = input.words?.length && plan.mode === "script" && !b.titleCard && b.text ? alignSpan(input.words, b.text, from)?.end : undefined;
    // A heading moved to when it is said keeps its planned length from there.
    // A Shorts line with only its start runs to the next line's time (the last line, to the end of the film).
    const nextFrom = plan.blocks.slice(i + 1).find((n) => n.from > b.from)?.from;
    const plannedEnd =
      b.to === null
        ? plan.mode === "script" || b.titleCard
          ? b.from
          : Math.max(from, nextFrom ?? ctx.duration)
        : plan.mode === "script"
          ? b.to
          : Math.max(b.to, from + (b.to - b.from));
    // A Shorts heading whose words were heard leaves once its point has been said (HEADING_HOLD after its sentence),
    // shown at least HEADING_MIN; not still up until the next heading comes (2026-12-14).
    const headingEnd = headingAt?.[i]?.end;
    const heading = plan.mode !== "script" && !b.titleCard && !!b.text;
    const rawEnd =
      headingEnd !== undefined && from === headingAt?.[i]?.at
        ? Math.max(headingEnd + HEADING_HOLD, rawStart + readTime(b.text))
        : heading && headingAt
          ? Math.min(Math.max(holdUntil(ctx, plannedEnd), rawStart + readTime(b.text)), rawStart + Math.max(HEADING_MAX_UNHEARD, readTime(b.text)))
          : holdUntil(ctx, spokenEnd !== undefined && spokenEnd > rawStart ? spokenEnd : plannedEnd);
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
      titleCards.push({ block: w.block, text: b.titleCard, keywords: b.keywords, slide: b.slides[0]?.number ?? null, start: w.start, end: Math.max(w.end, w.start + 4) });
    } else if (b.text || b.bullets.length) {
      panels.push({ block: w.block, start: w.start, end: w.end, text: b.text, keywords: b.keywords, bullets: b.bullets, ...(b.size && b.size !== 1 ? { size: b.size } : {}), ...(b.breakAt ? { breakAt: b.breakAt } : {}) });
    }
  });

  // Ask the Expert: the question is on screen for exactly its shot; the next text waits for it.
  const qShot = q ? { start: round(out(q.from)), end: round(out(q.to)) } : null;
  if (q && qShot) fitQuestionText(q.block, qShot, panels, windows);
  const titleSlides = new Set(titleCards.map((t) => t.slide));
  const lengths = input.brollLength ?? {};
  const brolls: BrollWindow[] = coverShortDoctorShots(
    placeBrolls(plan, windows, input.slidesWithMedia, out, total, ctx, input.brollAt ?? {}, lengths, brollSlots(plan, input.words, headingAt)).filter((b) => !titleSlides.has(b.slide)),
    lengths,
  );
  const plate =
    input.plate === false
      ? null
      : input.plateAt
        ? platePlacedByHand(input.plateAt, out, format, total)
        : placePlate(plan, format, panels, brolls, titleCards, windows, total, ctx);
  if (!plate && input.plate !== false) ctx.warnings.push("No free moment for the name plate.");
  // Nor the name plate or b-roll over the question: the doctor is seen listening.
  if (qShot) clearQuestion(qShot, brolls, input.plateAt ? null : plate, total);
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
  // Nor a title card ("Centre OST"): only a plate placed by hand can meet one.
  if (plate) {
    for (let i = titleCards.length - 1; i >= 0; i--) {
      const c = titleCards[i];
      const left = outsidePlate(c, plate, MIN_CARD_BESIDE_PLATE);
      if (left) Object.assign(c, left);
      else {
        titleCards.splice(i, 1);
        ctx.warnings.push(`The title card “${c.text.slice(0, 40)}” is left out: it would be on screen with the name plate. Move the plate if it should show.`);
      }
    }
  }
  // The doctor is on screen while the name plate is: b-roll gives way to it.
  if (plate) brollsAroundPlate(plate, brolls, ctx);
  // Shorts: the b-roll that comes in as the plate closes stays as long as its text needs to be read.
  if (plate && format === "short") brollReadAfterPlate(plate, panels, brolls, lengths, total);
  brollToTheEnd(brolls, [total], plate);
  if (format === "short") cutsToText(panels, brolls, plate, lengths);
  if (format === "short" && input.textInShot) textInOneShot(panels, brolls, plate, total);
  return {
    format,
    duration: round(total),
    segments: segments.map((s) => ({ from: round(s.from), to: round(s.to) })),
    panels: panels.map(roundTimes),
    brolls: brolls.map(roundTimes),
    titleCards: titleCards.map(roundTimes),
    plate: plate && roundTimes(plate),
    warnings: ctx.warnings,
    ...(format === "short" && input.textInShot ? { textInShot: true } : {}),
    ...(qShot ? { question: { ...qShot, ...(input.question?.voice ? { voice: input.question.voice } : {}) } } : {}),
  };
}

/**
 * Ask the Expert: the question's shot kept whole, the recording between it and the answer left out, and nothing before
 * it unless rows come before the question (`before`).
 */
function withQuestion(segments: Segment[], q: QuestionSpan, ctx: Ctx, before: boolean): Segment[] {
  const answer = Math.max(q.to, snapIn(ctx, q.answer, undefined, [0.8]));
  let keep = answer > q.to + 0.05 ? subtract(segments, { from: q.to, to: answer }) : segments;
  if (!before) keep = keep.flatMap((s) => (s.to <= q.from ? [] : [{ ...s, from: Math.max(s.from, q.from) }]));
  // The shot itself: whatever else was cut, all of it stays (joined to what touches it).
  keep = [...subtract(keep, { from: q.from, to: q.to }), { from: q.from, to: q.to }].sort((a, b) => a.from - b.from);
  return mergeSegments(keep.filter((s) => s.to - s.from > 0.05), 0.001);
}

function fitQuestionText(block: number, shot: { start: number; end: number }, panels: Panel[], windows: { block: number; start: number; end: number }[]) {
  for (const list of [panels, windows] as { block: number; start: number; end: number }[][]) {
    const own = list.find((p) => p.block === block);
    if (own) Object.assign(own, { start: shot.start, end: Math.max(shot.start, shot.end - 0.05) });
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (p === own || p.end <= shot.start || p.start >= shot.end) continue;
      if (p.end - shot.end < MIN_PANEL) list.splice(i, 1);
      else p.start = shot.end;
    }
  }
}

function clearQuestion(shot: { start: number; end: number }, brolls: BrollWindow[], plate: { start: number; end: number } | null, total: number) {
  for (let i = brolls.length - 1; i >= 0; i--) {
    const b = brolls[i];
    if (b.end <= shot.start || b.start >= shot.end) continue;
    if (b.end - shot.end < SHARED_MIN) brolls.splice(i, 1);
    else b.start = shot.end;
  }
  if (plate && plate.start < shot.end && plate.end > shot.start) {
    const length = plate.end - plate.start;
    plate.start = Math.min(shot.end + 0.3, Math.max(shot.end, total - length));
    plate.end = Math.min(total, plate.start + length);
  }
}

/** A cut this soon after a text has come in is moved to it (seconds). */
const CUT_TO_TEXT = 0.7;

/**
 * Shorts: a b-roll that starts (or gives way) just after a text has come in does so with the text, so words and picture
 * change together. A text up over a cut stays where it is (film.ts draws it over the transition). Times set by hand stay.
 */
function cutsToText(panels: Panel[], brolls: BrollWindow[], plate: { start: number; end: number } | null, lengths: Record<number, number>): void {
  brolls.sort((a, b) => a.start - b.start);
  const textAt = (t: number) => panels.find((p) => p.start < t - 0.02 && t - p.start <= CUT_TO_TEXT && p.end > t + 0.02)?.start;
  brolls.forEach((b, i) => {
    if (b.byHand) return;
    const prev = brolls[i - 1];
    const start = textAt(b.start);
    if (start !== undefined) {
      const joined = !!prev && prev.end > start - 0.02;
      const free = !plate || plate.end <= start || plate.start >= b.end;
      if (free && !(joined && (prev.byHand || start - prev.start < SHARED_MIN))) {
        if (joined) prev.end = start;
        // Never longer than its clip.
        b.end = Math.min(b.end, start + (lengths[b.slide] ?? Infinity));
        b.start = start;
      }
    }
    const next = brolls[i + 1];
    const end = next && next.start <= b.end + 0.02 ? undefined : textAt(b.end);
    if (end !== undefined && end - b.start >= SHARED_MIN) b.end = end;
  });
}

/** Seconds a Shorts text needs to be read. */
const shotRead = (text: string) => Math.min(3, Math.max(1.5, text.split(/\s+/).length * 0.3));

/**
 * Normal Shorts (the user's rule, 2026-12-18): a text belongs to one shot, the doctor or a b-roll, and goes with it at
 * the cut (film.ts draws it under the transition). It is kept in the shot it is up in the longest and ends (or starts)
 * with that shot; when that leaves too little time to read it, it gets more of the same shot, up to the text either
 * side of it. Other types keep a text still over the cut instead.
 */
export function textInOneShot(panels: Panel[], brolls: BrollWindow[], plate: { start: number; end: number } | null, total: number): void {
  const cuts = slideTimes(brolls, total);
  if (!cuts.length) return;
  const edges = [0, ...cuts, total];
  const shots = edges.slice(1).map((end, i) => ({ start: edges[i], end }));
  panels.sort((a, b) => a.start - b.start);
  panels.forEach((p, i) => {
    if (!cuts.some((c) => p.start < c - 0.02 && p.end > c + 0.02)) return;
    const need = Math.min(shotRead(p.text), Math.max(1.5, p.end - p.start));
    const before = panels[i - 1]?.end ?? -Infinity;
    const after = panels[i + 1]?.start ?? Infinity;
    const choices = shots.flatMap((s) => {
      const up = Math.min(p.end, s.end) - Math.max(p.start, s.start);
      if (up <= 0.02) return [];
      // The room it has in this shot: not over another text, nor the name plate.
      let lo = Math.max(s.start, before + 0.05), hi = Math.min(s.end, after - 0.05);
      if (plate && plate.start < hi && plate.end > lo) {
        if (p.start >= plate.start) lo = Math.max(lo, plate.end + 0.05);
        else hi = Math.min(hi, plate.start - 0.05);
      }
      let start = Math.max(p.start, lo), end = Math.min(p.end, hi);
      if (end - start < need) end = Math.min(hi, Math.max(end, start + need));
      if (end - start < need) start = Math.max(lo, end - need);
      return end - start > 0.3 ? [{ start, end, up, reads: Math.min(1, (end - start) / need) }] : [];
    });
    // Where it can be read; among those, where it was up the longest.
    const best = choices.sort((a, b) => (Math.abs(b.reads - a.reads) > 0.15 ? b.reads - a.reads : b.up - a.up))[0];
    if (best) {
      p.start = round(best.start);
      p.end = round(best.end);
    }
  });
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
    // The doctor's introduction is where the plate belongs (the long sample, and the editors' reference: name plate
    // while the doctor says who they are, then the title card). When it is shorter than the whole plate, the plate opens
    // and closes faster to fit (down to MIN_PACE, the complete plate still up 2 s) rather than moving onto the
    // subtitles, which it would push off the screen (2026-12-14).
    if (intro) {
      const limit = Math.min(total, ...[...cards, ...brolls].filter((x) => x.end > earliest).map((x) => x.start));
      const len = Math.min(want, limit - 0.1 - earliest);
      const motion = PLATE_IN.long + PLATE_OUT.long;
      if (len >= motion * MIN_PACE + 2 && !overlaps(brolls, earliest, earliest + len)) {
        const pace = Math.min(1, Math.max(MIN_PACE, (len - PLATE_FULL_VIEW) / motion));
        return { start: earliest, end: earliest + len, ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
      }
    }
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
  const afterTextFull = panels.map((x) => x.end + 0.1).find((s) => (!intro || s >= intro.start) && free(s, Math.min(want, total - s)) && total - s >= PLATE_IN.short * MIN_PACE + PLATE_OUT.short * MIN_PACE + 2);
  const afterText = afterTextFull;
  if (afterText !== undefined) {
    const len = Math.min(want, total - afterText);
    const pace = Math.min(1, Math.max(MIN_PACE, (len - PLATE_FULL_VIEW) / (PLATE_IN.short + PLATE_OUT.short)));
    return { ...span(afterText, len), ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
  }
  // The doctor is on screen only briefly between b-roll: a heading shows while it is said (at least TEXT_BEFORE_PLATE),
  // then the plate takes the rest of that stretch and the heading is cut short (makeRoomForPlate). Before, the plate
  // took the whole stretch and the heading waited for it: the epilepsy Short's first heading, said at 0.2 s, came at
  // 6.6 s.
  const motionShort = PLATE_IN.short + PLATE_OUT.short;
  for (const p of panels) {
    const s = p.start + TEXT_BEFORE_PLATE + 0.05;
    if (intro && s < intro.start) continue;
    if (hard.some((h) => h.start <= s && h.end > s)) continue;
    // Only where b-roll closes the stretch: elsewhere the text keeps its time and the plate waits as before.
    const after = hard.filter((h) => h.start > s);
    if (!after.length) continue;
    const limit = Math.min(total, ...after.map((h) => h.start)) - 0.05;
    const len = Math.min(want, limit - s);
    if (len < motionShort * MIN_PACE + 2) continue;
    const pace = Math.min(1, Math.max(MIN_PACE, (len - PLATE_FULL_VIEW) / motionShort));
    return { ...span(s, len), ...(pace < 1 ? { pace: Math.round(pace * 1000) / 1000 } : {}) };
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

/** How long a heading shows before the plate when they share a short stretch of the doctor (seconds). */
const TEXT_BEFORE_PLATE = 1.5;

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
    // The earliest that fits (2026-12-14: the longest had put it in the middle of the Eagle syndrome Short).
    { minPace: GAP_MIN_PACE, minFull: MIN_FULL_VIEW, pick: "intro" },
  ];
  // Not in the last 40 % of the film while an earlier stretch can take it, playing faster if it must (2026-12-14: the
  // plate had gone to the end of the Eagle syndrome Short, over the doctor's closing words).
  for (const early of [true, false])
  for (const p of passes) {
    const fits = gaps.map((g) => fit(g, p.minPace, p.minFull)).filter((f): f is { start: number; len: number; minPace: number } => !!f && (!early || f.start <= total * PLATE_LATEST));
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

/** Latest share of a Short's length the name plate starts at, while an earlier stretch can take it. */
const PLATE_LATEST = 0.6;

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

/** A moment this short of the doctor after the last b-roll is covered by it (seconds). */
export const LAST_DOCTOR_SHOT = 1.2;

/**
 * When b-roll is the last thing shown, the film ends on it (the user's rule, 2026-12-17): the doctor no longer comes back
 * for a fraction of a second before the end screen, or a question card (`ends`). A clip that is too short holds its last
 * picture for that moment. Also for times set by hand: no one means a flash. Not over the name plate.
 */
export function brollToTheEnd(brolls: BrollWindow[], ends: number[], plate: { start: number; end: number } | null = null): void {
  for (const end of ends) {
    const last = brolls.filter((b) => b.start < end - 0.05).sort((a, b) => b.end - a.end)[0];
    if (!last) continue;
    const gap = end - last.end;
    if (gap > 0 && gap < LAST_DOCTOR_SHOT && !(plate && plate.end > last.end && plate.start < end)) last.end = round(end);
  }
}

/** Shortest time a title card shows when the name plate takes part of its time. */
const MIN_CARD_BESIDE_PLATE = 1.5;

/**
 * No subtitle or on-screen text shows while the name plate is up, in every type of video (the editors, 2026-12-15).
 * The part of `x` clear of the plate: after it if at least `min` seconds are left there, else before it, else null.
 */
export function outsidePlate(x: { start: number; end: number }, plate: { start: number; end: number } | null, min: number): { start: number; end: number } | null {
  if (!plate || x.start >= plate.end || x.end <= plate.start) return { start: x.start, end: x.end };
  const after = round(plate.end + 0.05);
  const before = round(plate.start - 0.05);
  if (x.end - after >= min) return { start: after, end: x.end };
  if (before - x.start >= min) return { start: x.start, end: before };
  return null;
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
  // Text that was already on screen a while before the plate opens is cut short; text that would start under it waits.
  const before = (p: Panel) => p.start <= plate.start - TEXT_BEFORE_PLATE + 0.01;
  const first = panels.find((p) => p.end > plate.start && p.start < plate.end && !before(p));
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
    if (before(p)) {
      p.end = plate.start - 0.05;
      return;
    }
    const start = plate.end + 0.05;
    // Long enough to read (2026-12-22: "Transfusions Support Patients During Engraftment" had 1.2 s after the plate and
    // could not be read); the text after it moves along as far as it must, each still up for its own reading time
    // (same Short: "What Happens Before Stem Cell Infusion?" was pushed down to 1.8 s by that fix).
    // Only when all of that still fits before the end; else as before: at least MIN_TEXT_AFTER_PLATE.
    const moved: { n: Panel; start: number; end: number }[] = [];
    let at = Math.max(p.end, start + readTime(p.text)) + 0.05;
    for (let j = i + 1; j < panels.length && panels[j].start < at; j++) {
      const n = panels[j];
      const s = at;
      const e = Math.max(n.end, s + readTime(n.text));
      moved.push({ n, start: s, end: e });
      at = e + 0.05;
    }
    if (at - 0.05 <= total + 0.01) {
      p.start = start;
      p.end = Math.min(total, Math.max(p.end, start + readTime(p.text)));
      for (const m of moved) Object.assign(m.n, { start: m.start, end: Math.min(total, m.end) });
      return;
    }
    const next = panels[i + 1];
    const end = Math.max(p.end, Math.min(start + MIN_TEXT_AFTER_PLATE, next ? next.start - 0.05 : total));
    // Text with no room after the plate is trimmed or left out by clearPlate.
    if (end - start >= 0.3) {
      p.start = start;
      p.end = end;
    }
  });
}

/**
 * The b-roll that starts as the plate closes, with the text that waited for the plate: long enough to read that text
 * (2026-12-22, Ask the Expert: slide 1 was left 1.9 s); the b-roll after it moves along as far as it must, each keeping
 * its own length. Never longer than a video clip.
 */
function brollReadAfterPlate(plate: { end: number }, panels: Panel[], brolls: BrollWindow[], lengths: Record<number, number>, total: number) {
  const list = [...brolls].sort((a, b) => a.start - b.start);
  const i = list.findIndex((b) => !b.byHand && b.start >= plate.end - 0.01 && b.start <= plate.end + 0.3);
  if (i < 0) return;
  const b = list[i];
  const text = panels.find((p) => p.start >= b.start - 0.1 && p.start < b.end);
  if (!text) return;
  const end = Math.min(total, b.start + (lengths[b.slide] ?? Infinity), Math.max(b.end, b.start + readTime(text.text)));
  if (end <= b.end) return;
  b.end = end;
  for (let j = i + 1, at = end; j < list.length && list[j].start < at && !list[j].byHand; j++) {
    const n = list[j];
    const length = n.end - n.start;
    n.start = at;
    // Its own text, moved along by makeRoomForPlate, is read before the cut (a Short's text stays in one shot).
    const own = panels.find((p) => p.start >= n.start - 0.1 && p.start <= n.start + 0.3);
    const keep = Math.max(Math.min(length, MIN_BROLL), own ? readTime(own.text) : 0);
    n.end = Math.min(total, n.start + (lengths[n.slide] ?? Infinity), Math.max(n.end, n.start + keep));
    at = n.end;
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const roundTimes = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: round(x.start), end: round(x.end) });
