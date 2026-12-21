import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWhisper, type Word } from "@/lib/media/transcribe";
import {
  answerSegments,
  captionChunks,
  cardTimes,
  findAnswers,
  OPENING_LENGTH,
  QUESTION_CARD,
  questionCardLength,
  splitVoice,
  toFinal,
  type MythCard,
} from "@/lib/render/myth";
import { mythTimeline, spliceTimeline } from "@/lib/render/myth-timeline";
import { toOutput } from "@/lib/render/timeline";

// The raw recording behind the Myth vs Fact template (fortis_assests/Myth facts/raw_file.mp4, 173.8 s), transcribed.
const words = parseWhisper(JSON.parse(readFileSync("tests/fixtures/whisper-myth-raw.json", "utf8")));
const DURATION = 173.76;
// The questions as the template's ElevenLabs voice reads them.
const QUESTIONS = [
  "Menopause symptoms don't need treatment.",
  "Menopause happens soon after turning 40.",
  "Menopause affects only the reproductive system.",
  "Mood swings during menopause are just emotional weakness.",
  "Menopause starts only after periods completely stop.",
  "Bleeding after menopause is common.",
  "Calcium supplements should be started only after menopause.",
];
const said = (a: { from: number; to: number } | null) => (a ? words.filter((w) => w.start >= a.from - 0.01 && w.end <= a.to + 0.01).map((w) => w.text).join(" ") : null);

describe("finding the answers in the recording", () => {
  const found = findAnswers(words, QUESTIONS.map((text) => ({ text })), [], DURATION);

  it("starts each answer after the doctor's last reading of the myth", () => {
    // Read three times ("symptoms? Don't need treatment." … "Menopause. Don't require treatment."), then answered.
    expect(said(found[0])).toMatch(/^It's a myth\. Anything that affects your lifestyle does require treatment\./);
    expect(said(found[2])).toBe("It's a myth. Menopause affects the whole body, everything.");
    expect(said(found[3])).toMatch(/^It's a myth\. It's a hormonal change\..*These are solvable problems\.$/);
  });

  it("keeps an answer that restates the myth with its verdict", () => {
    expect(said(found[5])).toMatch(/^Bleeding after menopause is absolutely not common\./);
  });

  it("takes the longest answer when the myth is read again after it", () => {
    // Read twice, answered, then read again ("…what is the question you said? Starts only…") and "True."
    expect(said(found[4])).toMatch(/^It can be true\. Sometimes you are bleeding/);
  });

  it("leaves a myth the doctor paraphrased without an answer, and never ends on talk to the crew", () => {
    expect(found[1]).toBeNull(); // "Menopause can occur after 40."
    expect(found[6]).toBeNull(); // "Menopause after calcium is not required."
    expect(found.every((a) => !a || !/We will cut it/.test(said(a)!))).toBe(true);
  });

  it("stops an answer where an answer set by hand begins", () => {
    const qs = QUESTIONS.map((text, i) => ({ text, answer: i === 1 ? { from: 42.5, to: 60 } : null }));
    const a = findAnswers(words, qs, [], DURATION);
    expect(a[1]).toEqual({ from: 42.5, to: 60 });
    expect(a[0]!.to).toBeLessThanOrEqual(42.5);
    expect(said(a[0])).not.toMatch(/early menopause/);
  });
});

describe("question voice", () => {
  // silencedetect (−40 dB, 0.3 s) on the template's ElevenLabs file: 7 myths, 24.35 s.
  const GAPS = [
    { start: 2.594, end: 3.677 }, { start: 6.434, end: 6.959 }, { start: 9.533, end: 10.299 },
    { start: 13.353, end: 14.482 }, { start: 17.802, end: 18.408 }, { start: 20.333, end: 21.276 },
  ];
  it("is split at its pauses, one piece per myth, trimmed to the speech", () => {
    const pieces = splitVoice(GAPS, 24.35, 7)!;
    expect(pieces).toHaveLength(7);
    expect(pieces[0]).toEqual({ from: 0, to: 2.694 });
    expect(pieces[1].from).toBeCloseTo(3.627, 2);
    expect(pieces.every((p, i) => i === 0 || p.from >= pieces[i - 1].to - 0.11)).toBe(true);
  });
  it("cannot be split into more myths than it has pauses for", () => {
    expect(splitVoice(GAPS.slice(0, 3), 24.35, 7)).toBeNull();
  });
  it("sets how long the card stays: the voice plus a moment, never under 2.8 s", () => {
    expect(questionCardLength("Bleeding after menopause is common.", 2)).toBe(2.8);
    expect(questionCardLength("x", 3.5)).toBeCloseTo(QUESTION_CARD.voiceAt + 3.5 + QUESTION_CARD.after, 3);
    expect(questionCardLength("Can drinking carom seed water every day help resolve period-related problems?", null)).toBeGreaterThan(3.5);
  });
});

describe("subtitles", () => {
  const segs = [{ from: 29.9, to: 61.2 }];
  const out = (raw: number) => toOutput(segs, raw);
  const caps = captionChunks(words, segs, out, [10]);
  it("show two or three words at a time, a new one after a full stop or comma", () => {
    expect(caps[0].text).toBe("It's a myth.");
    expect(caps.every((c) => c.text.split(" ").length <= 3)).toBe(true);
    expect(caps.every((c) => c.text.length <= 22 || !c.text.includes(" "))).toBe(true);
    // Punctuation only ever ends a subtitle.
    for (const c of caps) expect(/[.,?!;:]$/.test(c.text.split(" ").slice(0, -1).join(" "))).toBe(false);
  });
  it("never overlap and never run across a question card", () => {
    caps.forEach((c, i) => i && expect(c.start).toBeGreaterThanOrEqual(caps[i - 1].end - 0.001));
    expect(caps.some((c) => c.start < 10 && c.end > 10.001)).toBe(false);
  });
});

describe("cards in the film's time", () => {
  const cards: MythCard[] = [
    { kind: "opening", at: 0, length: OPENING_LENGTH },
    { kind: "question", index: 0, text: "A?", at: 0, length: 3, voice: null },
    { kind: "question", index: 1, text: "B?", at: 10, length: 3, voice: null },
  ];
  it("come before the answer they introduce", () => {
    expect(cardTimes(cards).map((c) => [c.start, c.end])).toEqual([
      [0, 6.33],
      [6.33, 9.33],
      [19.33, 22.33],
    ]);
    expect(toFinal(cards, 0)).toBe(9.33);
    expect(toFinal(cards, 10)).toBe(22.33);
    // An end exactly where a card starts stays before that card.
    expect(toFinal(cards, 10, "end")).toBe(19.33);
  });
  it("move b-roll and subtitles later, and stop them where a card starts", () => {
    const t = spliceTimeline({
      format: "short", duration: 20, segments: [{ from: 0, to: 20 }], panels: [], titleCards: [], plate: null, warnings: [],
      brolls: [{ slide: 1, start: 2, end: 4 }, { slide: 2, start: 8, end: 13 }],
      captions: [{ start: 9.5, end: 10.4, text: "x" }],
      myth: { cards },
    });
    expect(t.duration).toBe(32.33);
    expect(t.brolls).toEqual([{ slide: 1, start: 11.33, end: 13.33 }, { slide: 2, start: 17.33, end: 19.33 }]);
    expect(t.captions).toEqual([{ start: 18.83, end: 19.33, text: "x" }]);
  });
});

describe("Myth vs Fact timeline", () => {
  const pauses = [] as { start: number; end: number }[];
  const t = mythTimeline({
    myth: { questions: QUESTIONS.map((text, i) => ({ text, answer: i === 1 ? { from: 42.5, to: 60 } : i === 6 ? { from: 163.2, to: 166.7 } : null })) },
    words: words as Word[],
    pauses,
    duration: DURATION,
    voice: null,
  });
  const qs = t.myth!.cards.filter((c) => c.kind === "question");
  it("opens with the intro and title, then a card before each answer, in order", () => {
    expect(t.myth!.cards[0]).toEqual({ kind: "opening", at: 0, length: OPENING_LENGTH });
    expect(qs.map((c) => c.kind === "question" && c.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(qs[0].at).toBe(0);
    qs.forEach((c, i) => i && expect(c.at).toBeGreaterThan(qs[i - 1].at + 1));
  });
  it("has no name plate or on-screen text, and subtitles throughout", () => {
    expect(t.plate).toBeNull();
    expect(t.panels).toEqual([]);
    expect(t.captions!.length).toBeGreaterThan(40);
    expect(t.captions!.at(-1)!.text).toMatch(/before menopause\.$/);
  });
  it("says when there is no question voice, and which myths have no answer", () => {
    expect(t.warnings.some((w) => /No question voice/.test(w))).toBe(true);
    const missing = mythTimeline({ myth: { questions: QUESTIONS.map((text) => ({ text })) }, words, pauses, duration: DURATION, voice: null });
    expect(missing.warnings.filter((w) => /was not found in the recording/.test(w))).toHaveLength(2);
    expect(missing.myth!.cards.filter((c) => c.kind === "question")).toHaveLength(5);
  });
  it("keeps only the kept parts that lie inside the answers", () => {
    expect(answerSegments([{ from: 0, to: 50 }, { from: 70, to: 100 }], [{ from: 30, to: 45 }, { from: 60, to: 80 }])).toEqual([[{ from: 30, to: 45 }], [{ from: 70, to: 80 }]]);
  });
  it("places b-roll added by hand (no planning document) at its recording times, after the cards before it", () => {
    const raw = 50; // inside question 2's answer (42.5–60)
    const withBroll = mythTimeline({
      myth: { questions: QUESTIONS.map((text, i) => ({ text, answer: i === 1 ? { from: 42.5, to: 60 } : i === 6 ? { from: 163.2, to: 166.7 } : null })) },
      words: words as Word[],
      pauses,
      duration: DURATION,
      voice: null,
      slidesWithMedia: [1],
      brollAt: { 1: { from: raw, to: raw + 3 } },
    });
    const spliced = spliceTimeline(withBroll);
    expect(spliced.brolls).toHaveLength(1);
    const b = spliced.brolls[0];
    expect(b.slide).toBe(1);
    expect(b.end - b.start).toBeGreaterThan(2);
    // In the film it starts after question 2's card.
    expect(b.start).toBeGreaterThanOrEqual(toFinal(spliced.myth!.cards, qs[1].at));
  });
});
