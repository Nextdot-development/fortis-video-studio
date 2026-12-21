import type { Pause } from "@/lib/media/audio";
import { cleanWords } from "@/lib/transcript-clean";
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
import { brollToTheEnd, buildTimeline, finishSentence, thanksEnd, toOutput, type Segment, type Timeline } from "./timeline";
import { applyTidy, findTidyCuts, otherCut, settleWords, type OtherStretch } from "./tidy";

const EMPTY_PLAN: Plan = {
  title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
  start: null, end: null, cuts: [], blocks: [], mode: "table", links: [], problems: [], warnings: [],
};

/** "question 2", "questions 2 and 5", "questions 1, 3 and 4". */
const listed = (n: number[]) => (n.length === 1 ? `question ${n[0]}` : `questions ${n.slice(0, -1).join(", ")} and ${n.at(-1)}`);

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
    // BG cut keeps the Shorts name plate (Myth vs Fact has none).
    plate: t.plate ? { ...span(t.plate), ...(t.plate.pace ? { pace: t.plate.pace } : {}) } : null,
    ...(t.zooms ? { zooms: t.zooms.map(span) } : {}),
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
  /** The same speech written in Hindi or Marathi, when it has been (a closing thank-you is looked for there first). */
  spoken?: Word[] | null;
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
  extraFillers?: boolean;
  tightPauses?: boolean;
  /** Where anyone but the doctor is heard (the question read to them): always cut, tidying or not (2026-12-15). */
  others?: OtherStretch[];
  /** The subtitles' words when corrected by hand (settings.captions); else the transcript's. */
  captionWords?: Word[] | null;
  /** False: the film has no subtitles (the Questions tab's switch). */
  subtitles?: boolean;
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
  // An answer never stops before its sentence does, whoever set its end: on to the end of the sentence, but not into the
  // next answer or someone else's voice. Cuts made by hand that stopped at the old end go on with it.
  let chosen = input.segments ?? [];
  present.forEach((p, k) => {
    const other = (input.others ?? []).find((o) => o.end > p.answer.to && o.start >= p.answer.to - 0.5);
    const limit = Math.min(present[k + 1]?.answer.from ?? Infinity, other?.start ?? Infinity);
    const was = p.answer.to;
    const to = finishSentence(was, words, input.pauses, input.duration, limit);
    if (to <= was + 0.01) return;
    p.answer = { ...p.answer, to };
    chosen = chosen.map((s) => (Math.abs(s.to - was) < 0.06 ? { ...s, to } : s));
  });
  const kept = custom ? chosen : present.map((p) => p.answer);
  const perAnswer = answerSegments(kept, present.map((p) => p.answer));
  let segments = perAnswer.flat();
  // Pauses, fillers and repeats inside the answers come out, as in every edit (cuts chosen by hand already did).
  if (!custom && input.tidy !== false && words.length) segments = applyTidy(segments, findTidyCuts(words, input.pauses, segments, { extraFillers: input.extraFillers, tightPauses: input.tightPauses, others: input.others }));

  if (!custom) segments = applyTidy(segments, (input.others ?? []).map(otherCut).filter((c) => c.to - c.from >= 0.08));

  // A thank-you at the end of the last answer ends the video.
  const lastAnswer = present.at(-1)?.answer;
  if (lastAnswer) {
    const inside = answerSegments(segments, [lastAnswer])[0];
    const end = inside.length ? thanksEnd(inside, { words, spoken: input.spoken, pauses: input.pauses }, custom) : null;
    if (end !== null) segments = segments.flatMap((s) => (s.from >= end && s.from < lastAnswer.to ? [] : [{ ...s, to: s.to > end && s.from < end ? end : s.to }])).filter((s) => s.to - s.from > 0.05);
  }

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
    warnings.push(
      `The question voice has no reading of ${listed(questions.flatMap((_, i) => (input.voice![i] ? [] : [i + 1])))}, so ${input.voice.filter((v) => !v).length > 1 ? "those cards play" : "that card plays"} with music only. Check that the voice file reads every myth as it is written.`,
    );

  const breaks = cards.filter((c) => c.at > 0).map((c) => c.at);
  // B-roll at the end of an answer stays up to the next card.
  brollToTheEnd(t.brolls, breaks);
  const subtitled = input.captionWords?.length ? settleWords(input.captionWords, input.pauses) : words;
  const captions = subtitled.length && input.subtitles !== false ? captionChunks(cleanWords(subtitled), t.segments, out, breaks) : [];
  return { ...t, captions, myth: { cards }, warnings: [...warnings, ...t.warnings] };
}
