import type { Pause } from "@/lib/media/audio";
import type { Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import {
  answerSegments,
  captionChunks,
  findAnswers,
  OPENING_LENGTH,
  questionCardLength,
  toFinal,
  type MythCard,
  type MythSettings,
} from "./myth";
import { buildTimeline, toOutput, type Segment, type Timeline } from "./timeline";
import { applyTidy, findTidyCuts, settleWords } from "./tidy";

const EMPTY_PLAN: Plan = {
  title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
  start: null, end: null, cuts: [], blocks: [], mode: "table", links: [], problems: [], warnings: [],
};

const clip = (s: string) => (s.length > 50 ? `${s.slice(0, 48)}…` : s);

/**
 * The timeline in the film's own time, cards included: b-roll and subtitles move later by the cards before them,
 * and anything that would run into a card stops where the card starts. `duration` becomes the film's length before
 * the end screen. Segments stay as they are (raw seconds of the doctor's speech).
 */
export function spliceTimeline(t: Timeline): Timeline {
  const cards = t.myth?.cards ?? [];
  if (!cards.length) return t;
  const span = <T extends { start: number; end: number }>(x: T): T => {
    const limit = Math.min(...cards.filter((c) => c.at > x.start + 0.001).map((c) => c.at), Infinity);
    return { ...x, start: toFinal(cards, x.start), end: toFinal(cards, Math.min(x.end, limit), "end") };
  };
  return {
    ...t,
    duration: Math.round((t.duration + cards.reduce((s, c) => s + c.length, 0)) * 1000) / 1000,
    brolls: t.brolls.map(span).filter((b) => b.end - b.start > 0.3),
    panels: t.panels.map(span),
    titleCards: [],
    plate: null,
    strip: t.strip ? span(t.strip) : t.strip,
    captions: (t.captions ?? []).map(span).filter((c) => c.end - c.start > 0.05),
    ...(t.phrases
      ? {
          phrases: t.phrases.map((p) => {
            const s = span({ start: p.words[0].start, end: p.end });
            const shift = s.start - p.words[0].start;
            return { ...p, words: p.words.map((w) => ({ ...w, start: Math.round((w.start + shift) * 1000) / 1000 })), end: s.end };
          }),
        }
      : {}),
  };
}

/**
 * Myth vs Fact: the doctor's answers (found in the transcript, or set by hand), tidied like any edit, with the opening
 * and one question card before each answer, and short subtitles. B-roll comes from the planning document if there is
 * one. Times in the result are seconds of the doctor's edited speech, as in every timeline; the cards are added
 * between them when the film is made (myth.ts toFinal).
 */
export function mythTimeline(input: {
  myth: MythSettings;
  words: Word[] | null;
  pauses: Pause[];
  duration: number;
  /** Kept parts chosen in the Cuts tab (raw seconds); only what lies inside the answers is used. */
  segments?: Segment[] | null;
  /** Each question's piece of the question voice (seconds in the voice file); null without a voice file. */
  voice?: ({ from: number; to: number } | null)[] | null;
  plan?: Plan | null;
  slidesWithMedia?: number[];
  brollLength?: Record<number, number> | null;
  brollAt?: Record<number, { from: number; to: number }> | null;
  tidy?: boolean;
}): Timeline {
  const warnings: string[] = [];
  const words = input.words?.length ? settleWords(input.words, input.pauses) : [];
  const questions = input.myth.questions.filter((q) => q.text.trim());
  if (!questions.length) warnings.push("Add the myths (one per question card) in the Questions tab.");
  if (!words.length && questions.some((q) => !q.answer))
    warnings.push("The recording has no transcript, so the answers cannot be found: set each answer's times in the Questions tab.");
  // Answers set by hand work without a transcript.
  const found = findAnswers(words, questions, input.pauses, input.duration);
  const present = questions.flatMap((q, i) => {
    const a = found[i];
    if (!a) {
      warnings.push(`Question ${i + 1} (“${clip(q.text)}”) was not found in the recording, so its card is left out. Set where its answer is in the Questions tab.`);
      return [];
    }
    return [{ q, i, answer: a }];
  });
  // Answers in recording order, never overlapping.
  present.sort((a, b) => a.answer.from - b.answer.from);
  for (let k = 1; k < present.length; k++) {
    const prev = present[k - 1].answer;
    if (present[k].answer.from < prev.to) prev.to = present[k].answer.from;
  }

  const custom = !!input.segments?.length;
  const kept = custom ? input.segments! : present.map((p) => p.answer);
  const perAnswer = answerSegments(kept, present.map((p) => p.answer));
  let segments = perAnswer.flat();
  // Pauses, fillers and repeats inside the answers come out, as in every edit (cuts chosen by hand already did).
  if (!custom && input.tidy !== false && words.length) segments = applyTidy(segments, findTidyCuts(words, input.pauses, segments));

  const t = buildTimeline({
    plan: input.plan ?? EMPTY_PLAN,
    pauses: input.pauses,
    duration: input.duration,
    format: "short",
    slidesWithMedia: input.slidesWithMedia ?? [],
    segments: segments.length ? segments : [{ from: 0, to: Math.min(1, input.duration) }],
    brollLength: input.brollLength,
    brollAt: input.brollAt,
    words: input.words,
    tidy: false,
    plate: false,
  });
  // On-screen text and title cards from a planning document are not part of this template: subtitles replace them.
  t.panels = [];
  t.titleCards = [];

  const out = (raw: number) => toOutput(t.segments, raw);
  const cards: MythCard[] = [{ kind: "opening", at: 0, length: OPENING_LENGTH }];
  present.forEach((p, k) => {
    if (!perAnswer[k].length) {
      warnings.push(`Question ${p.i + 1}'s answer is cut out completely, so its card is left out.`);
      return;
    }
    const v = input.voice?.[p.i] ?? null;
    cards.push({
      kind: "question",
      index: p.i,
      text: p.q.text.trim(),
      at: Math.round(out(perAnswer[k][0].from) * 1000) / 1000,
      length: questionCardLength(p.q.text, v ? v.to - v.from : null),
      voice: v,
      answer: p.answer,
      ...(p.q.answer ? { byHand: true } : {}),
    });
  });
  if (input.voice === null && questions.length) warnings.push("No question voice: the question cards play with music only. Add the voice recording in the Questions tab.");
  if (input.voice && input.voice.length && input.voice.some((v) => !v))
    warnings.push(`The question voice could not be split into ${questions.length} questions (it needs a clear pause between each); the cards without a voice play with music only.`);

  const breaks = cards.filter((c) => c.at > 0).map((c) => c.at);
  const captions = words.length ? captionChunks(words, t.segments, out, breaks) : [];
  return { ...t, captions, myth: { cards }, warnings: [...warnings, ...t.warnings] };
}
