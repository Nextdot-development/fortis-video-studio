import type { Pause } from "@/lib/media/audio";
import { visibleLength } from "@/lib/subtitle-language";
import type { Word } from "@/lib/media/transcribe";
import { lastThanks } from "./thanks";
import type { Segment } from "./timeline";

/**
 * Myth vs Fact (from the Fortis Hiranandani sample, 92 s, 30 fps): the doctor's intro card and the "Myth or Fact"
 * title open the film; each myth is shown on a question card, read by a recorded voice, and followed by the doctor's
 * answer with short subtitles. See docs/house-style.md, "Myth vs Fact".
 */

/** One myth: the question as shown on its card, and (optionally) where the doctor's answer is in the raw recording. */
export type MythQuestion = { text: string; answer?: { from: number; to: number } | null };

/** Kept in edit.settings.myth. Files are paths inside storage. */
export type MythSettings = {
  questions: MythQuestion[];
  /** One recording of every question read in order, with a pause between them (e.g. an ElevenLabs file). */
  voice?: string | null;
  /** The doctor's photo for the intro card; without one, a frame of the recording is used. */
  photo?: string | null;
};

/** A card put between the doctor's answers. `at`: where it goes, in seconds of the doctor's edited speech. */
export type MythCard =
  | { kind: "opening"; at: number; length: number }
  /** BG cut: the designed poster (the edit's thumbnail) held before the doctor. */
  | { kind: "poster"; at: number; length: number }
  | {
      kind: "question";
      index: number;
      text: string;
      at: number;
      length: number;
      voice: { from: number; to: number } | null;
      /** Where the answer is in the raw recording (found or set by hand), for the Questions tab. */
      answer?: { from: number; to: number };
      /** True when the answer's times were set by hand. */
      byHand?: boolean;
    };

export type Caption = { start: number; end: number; text: string };

/** Intro card (doctor's photo and name) then the "Myth or Fact" title: the sample's first 6.33 s. */
export const OPENING = { intro: 3, title: 3.33 } as const;
export const OPENING_LENGTH = OPENING.intro + OPENING.title;

/**
 * Question card: slides in (0.35 s), the question marks pop in, the text fades in letter by letter, the voice reads
 * the question from 0.35 s; the card holds ≈ 0.45 s after the voice ends, then a light flash leads to the doctor.
 * The sample's cards last 2.7–3.1 s.
 */
export const QUESTION_CARD = { voiceAt: 0.35, after: 0.45, min: 2.8, max: 8, readPerWord: 0.33 };

export function questionCardLength(text: string, voiceSeconds: number | null): number {
  const Q = QUESTION_CARD;
  const read = voiceSeconds ?? text.trim().split(/\s+/).filter(Boolean).length * Q.readPerWord + 0.3;
  return Math.round(Math.min(Q.max, Math.max(Q.min, Q.voiceAt + read + Q.after)) * 1000) / 1000;
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bcan't\b/g, "can not"], [/\bwon't\b/g, "will not"], [/\b(\w+)n't\b/g, "$1 not"], [/\b(\w+)'re\b/g, "$1 are"], [/\b(\w+)'s\b/g, "$1"],
];
const STOP = new Set([
  "a", "an", "the", "is", "are", "was", "be", "of", "to", "in", "on", "for", "and", "or", "it", "its", "that", "this", "do", "does", "can", "you",
  "your", "i", "so", "just", "not", "after", "should", "will", "with",
]);
/**
 * Share of a question's word weight that must be heard (two words or more) for a stretch to count as reading it.
 * A word's weight is 1 ÷ the number of questions it is in, so the topic word every question shares ("menopause")
 * counts for little and the words that make this question different count fully.
 */
const READ_SHARE = 0.55;
const ends = (w: Word) => /[.?!]$/.test(w.text);

/** Words of a text, lower case, without punctuation, contractions written out. */
export function tokens(text: string): string[] {
  let s = text.toLowerCase().replace(/[’`]/g, "'");
  for (const [re, to] of CONTRACTIONS) s = s.replace(re, to);
  return s.split(/[^a-z0-9%]+/).filter(Boolean);
}

/** Words doctors swap when they repeat a question. */
const SYNONYM: Record<string, string> = { require: "need", required: "need", requires: "need", needs: "need", needed: "need" };
const base = (w: string) => SYNONYM[w] ?? w;
/** Same word, allowing a different ending ("require" / "requires", "stop" / "stopped"). */
const sameWord = (x: string, y: string) => {
  const a = base(x), b = base(y);
  return a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4) && Math.abs(a.length - b.length) <= 3);
};
/** Words of a verdict: a stretch that matches the question but adds one of these is the answer restating it. */
const VERDICT = new Set(["not", "never", "no", "absolutely", "myth", "true", "false", "wrong", "fact"]);

/**
 * Where the question is read in the transcript: word index ranges whose words cover at least half of it (two words
 * or more). A reading ends at its sentence's end once it covers that much, so it never runs on into the answer.
 */
export function questionReadings(words: Word[], question: string, all: string[] = [question]): { first: number; last: number; restates: boolean }[] {
  const content = (text: string) => [...new Set(tokens(text).filter((t) => !STOP.has(t)))];
  const want = content(question);
  if (!want.length) return [];
  const others = all.map(content);
  const weight = new Map(want.map((q) => [q, 1 / Math.max(1, others.filter((o) => o.some((t) => sameWord(t, q))).length)]));
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  // Two words of a short question, three of a longer one ("…does require treatment" in an answer is not a reading).
  const words_ = want.length >= 4 ? 3 : Math.min(2, want.length);
  const enough = (got: Set<string>) => got.size >= words_ && [...got].reduce((s, q) => s + weight.get(q)!, 0) >= total * READ_SHARE;
  const heard = words.map((w) => tokens(w.text));
  const asked = new Set(tokens(question));
  const found: { first: number; last: number; restates: boolean }[] = [];
  const span = want.length + 5;
  for (let i = 0; i < words.length; i++) {
    if (!heard[i].some((h) => want.some((q) => sameWord(h, q)))) continue;
    // A question is read as a sentence of its own: it starts after a full stop or a pause (its first matching word
    // at most two words in: "Most women during menopause…").
    const opens = (j: number) => j === 0 || ends(words[j - 1]) || words[j].start - words[j - 1].end >= 0.3;
    if (![i, i - 1, i - 2].some((j) => j >= 0 && opens(j))) continue;
    const got = new Set<string>();
    let last = i;
    for (let k = i; k < Math.min(words.length, i + span); k++) {
      for (const h of heard[k]) {
        const q = want.find((q) => sameWord(h, q));
        if (q && !got.has(q)) {
          got.add(q);
          last = k;
        }
      }
      if (enough(got) && ends(words[k])) break;
    }
    if (enough(got)) {
      const restates = heard.slice(i, last + 1).flat().some((t) => VERDICT.has(t) && !asked.has(t));
      found.push({ first: i, last, restates });
      i = last;
    }
  }
  return found;
}

/**
 * Where each answer is in the raw recording, from the transcript: the doctor reads the myth (often more than once,
 * sometimes again after answering) and answers it. The answer is the longest stretch after one of the question's
 * readings, up to the next reading or the first reading of a later question. An answer that restates the question
 * ("Bleeding after menopause is absolutely not common") starts with that sentence. Answers set by hand are kept.
 * A question never read aloud has no answer (null) until one is set.
 */
export function findAnswers(words: Word[], questions: MythQuestion[], pauses: Pause[], duration: number): ({ from: number; to: number } | null)[] {
  const texts = questions.map((q) => q.text);
  const readings = questions.map((q) => questionReadings(words, q.text, texts));
  const out: ({ from: number; to: number } | null)[] = [];
  let cursor = 0; // word index the next question's reading must come after
  for (let i = 0; i < questions.length; i++) {
    const own = questions[i].answer;
    if (own && own.to > own.from) {
      // Times from the planning sheet may run "to the end": kept inside the recording.
      out.push({ from: own.from, to: Math.min(own.to, duration) });
      cursor = Math.max(cursor, words.findIndex((w) => w.start >= own.to));
      if (cursor < 0) cursor = words.length;
      continue;
    }
    const mine = readings[i].filter((r) => r.first >= cursor);
    if (!mine.length) {
      out.push(null);
      continue;
    }
    // The next question read after this one's first reading ends this answer.
    const nextAt = Math.min(nextReading(readings, questions, words, i, mine[0].first), words.length);
    const before = mine.filter((r) => r.first < nextAt);
    // Each stretch after a reading, to the next reading (or the next question). A reading that restates the question
    // with a verdict is part of the answer, not a reading.
    const asks = before.filter((r) => !r.restates);
    const stretches = asks
      .map((r, k) => ({ reading: r, from: r.last + 1, to: (k + 1 < asks.length ? asks[k + 1].first : nextAt) - 1 }))
      .filter((s) => s.from <= s.to);
    const best = stretches.sort((a, b) => words[b.to].end - words[b.from].start - (words[a.to].end - words[a.from].start))[0];
    if (!best) {
      out.push(null);
      continue;
    }
    let startWord = best.from;
    // A reading that ends mid-sentence is the start of the answer's own sentence: keep that sentence whole.
    if (!/[.?!,]$/.test(words[best.reading.last].text)) {
      startWord = best.reading.last;
      while (startWord > best.reading.first && !ends(words[startWord - 1])) startWord--;
    }
    const from = startWord > 0 ? Math.max(words[startWord - 1].end, words[startWord].start - 0.15) : Math.max(0, words[0].start - 0.15);
    let endWord = best.to;
    // A next question started without a pause ("…everything. Most women during…"): end at the full stop.
    for (let k = endWord, n = 0; k > startWord && n <= 3; k--, n++) {
      if (ends(words[k])) {
        endWord = k;
        break;
      }
    }
    let to = Math.min(duration, words[endWord].end + 0.25);
    if (best.to === words.length - 1) {
      const end = trimChatter(words, startWord, pauses, duration);
      if (end === -1) {
        out.push(null);
        cursor = nextAt;
        continue;
      }
      to = end ?? to;
    }
    out.push(to - from > 0.5 ? { from: round(from), to: round(to) } : null);
    cursor = nextAt;
  }
  return out;
}

/** Index of the first word of any later question's reading (or answer set by hand) after word `after`. */
function nextReading(readings: { first: number; last: number }[][], questions: MythQuestion[], words: Word[], i: number, after: number): number {
  let best = Infinity;
  for (let j = i + 1; j < questions.length; j++) {
    const r = readings[j].find((x) => x.first > after);
    if (r) best = Math.min(best, r.first);
    const own = questions[j].answer;
    if (own && own.to > own.from) {
      const k = words.findIndex((w) => w.end > own.from + 0.05);
      if (k > after) best = Math.min(best, k);
    }
  }
  return Number.isFinite(best) ? best : Number.MAX_SAFE_INTEGER;
}

/**
 * The last answer: the recording often ends with talk to the crew ("Okay? Yes. We will cut it…"). Speech after a
 * pause of 1 s or more that lasts under 5 s in all is left out; -1 when the whole stretch is such talk.
 */
function trimChatter(words: Word[], from: number, pauses: Pause[], duration: number): number | null {
  const tail = words.slice(from);
  if (from > 0 && tail.length && tail[0].start - words[from - 1].end >= 1 && tail.at(-1)!.end - tail[0].start < 5) return -1;
  for (let k = 1; k < tail.length; k++) {
    const gap = tail[k].start - tail[k - 1].end;
    const rest = tail.at(-1)!.end - tail[k].start;
    // A goodbye is not chatter: the video ends after it (closingThanks).
    if (gap >= 1 && rest < 5 && lastThanks(tail.slice(k), pauses) < 0) {
      const p = pauses.find((x) => x.start >= tail[k - 1].end - 0.2 && x.start <= tail[k].start);
      return Math.min(duration, round((p ? p.start : tail[k - 1].end) + 0.25));
    }
  }
  return null;
}

/** Kept parts (raw seconds) inside the answers, each answer's parts in order. Parts outside every answer go. */
export function answerSegments(kept: Segment[], answers: { from: number; to: number }[]): Segment[][] {
  return answers.map((a) =>
    kept.flatMap((s) => {
      const from = Math.max(s.from, a.from);
      const to = Math.min(s.to, a.to);
      return to - from > 0.05 ? [{ from: round(from), to: round(to) }] : [];
    }),
  );
}

/**
 * Subtitles as the sample shows them: two or three words at a time (at most 22 letters), a new one after a
 * comma or full stop, each from when its first word is said. `out` maps raw seconds to the edited speech;
 * `breaks` are edited-speech times a subtitle never runs across (where a question card comes).
 */
export function captionChunks(words: Word[], segments: Segment[], out: (raw: number) => number, breaks: number[] = []): Caption[] {
  const kept = words.filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  const chunks: { words: Word[]; start: number; end: number }[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    chunks.push({ words: cur, start: out(cur[0].start), end: out(cur.at(-1)!.end) });
    cur = [];
  };
  for (const w of kept) {
    const prev = cur.at(-1);
    const text = [...cur, w].map((x) => x.text).join(" ");
    const crosses = prev && breaks.some((b) => out(prev.end) <= b + 0.001 && out(w.start) >= b - 0.001);
    if (prev && (cur.length >= 3 || visibleLength(text) > 22 || /[.,?!;:।]$/.test(prev.text) || out(w.start) - out(prev.end) > 0.6 || crosses)) flush();
    cur.push(w);
  }
  flush();
  return chunks.map((c, i) => {
    const next = chunks[i + 1];
    const limit = Math.min(next ? next.start : Infinity, ...breaks.filter((b) => b > c.start + 0.01));
    return { start: round(c.start), end: round(Math.min(c.end + 0.35, limit)), text: c.words.map((w) => w.text).join(" ") };
  });
}

/**
 * One piece of the question voice per question: the file is split at its longest pauses (a reader leaves a clear gap
 * between questions). Pieces are trimmed to the speech. Null if the file has fewer pieces than questions.
 */
export function splitVoice(pauses: Pause[], duration: number, count: number): { from: number; to: number }[] | null {
  if (count < 1) return [];
  const inner = pauses.filter((p) => p.start > 0.05 && p.end < duration - 0.05);
  if (inner.length < count - 1) return null;
  const cuts = [...inner].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, count - 1).sort((a, b) => a.start - b.start);
  const lead = pauses.find((p) => p.start <= 0.05);
  const tail = pauses.find((p) => p.end >= duration - 0.05);
  const edges = [lead ? lead.end : 0, ...cuts.flatMap((c) => [c.start, c.end]), tail ? tail.start : duration];
  const pieces: { from: number; to: number }[] = [];
  for (let i = 0; i < count; i++) pieces.push({ from: round(Math.max(0, edges[2 * i] - 0.05)), to: round(Math.min(duration, edges[2 * i + 1] + 0.1)) });
  return pieces;
}

/** Question voice matched by its words: a reading ends at a sentence end or a pause this long (seconds). */
export const VOICE_MATCH = { gap: 0.3, maxUnits: 3, minScore: 0.5, lead: 0.05, tail: 0.15 };

/**
 * Each question's piece of the question voice, found by what is said in it (the voice file's transcript): the file is
 * broken into readings at sentence ends and pauses, and each question takes the run of up to three readings that
 * shares most of its words (F-score over the words that carry meaning). The questions may be read in any order;
 * anything else said ("Myth number one", an intro) matches nothing and is left out. Null for a question not heard.
 */
export function matchVoice(words: Word[], questions: string[], duration: number): ({ from: number; to: number } | null)[] {
  const V = VOICE_MATCH;
  const units: { first: number; last: number }[] = [];
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (!prev || ends(prev) || w.start - prev.end >= V.gap) units.push({ first: i, last: i });
    else units[units.length - 1].last = i;
  });
  const content = (ts: string[]) => ts.filter((t) => !STOP.has(t));
  const score = (want: string[], heard: string[]) => {
    if (!want.length || !heard.length) return 0;
    const used = new Set<number>();
    let hit = 0;
    for (const w of want) {
      const k = heard.findIndex((h, j) => !used.has(j) && sameWord(w, h));
      if (k >= 0) {
        used.add(k);
        hit++;
      }
    }
    const recall = hit / want.length, precision = hit / heard.length;
    return hit ? (2 * recall * precision) / (recall + precision) : 0;
  };
  const wants = questions.map((q) => content(tokens(q)));
  const candidates: { q: number; u0: number; u1: number; s: number }[] = [];
  for (let u0 = 0; u0 < units.length; u0++)
    for (let u1 = u0; u1 < Math.min(units.length, u0 + V.maxUnits); u1++) {
      const heard = content(words.slice(units[u0].first, units[u1].last + 1).flatMap((w) => tokens(w.text)));
      wants.forEach((want, q) => {
        const s = score(want, heard);
        if (s >= V.minScore) candidates.push({ q, u0, u1, s });
      });
    }
  // Best matches first; ties go to the shorter reading. Each question once, each reading once.
  candidates.sort((a, b) => b.s - a.s || a.u1 - a.u0 - (b.u1 - b.u0));
  const out: ({ from: number; to: number } | null)[] = questions.map(() => null);
  const taken = new Set<number>();
  for (const c of candidates) {
    if (out[c.q]) continue;
    const span = Array.from({ length: c.u1 - c.u0 + 1 }, (_, k) => c.u0 + k);
    if (span.some((u) => taken.has(u))) continue;
    span.forEach((u) => taken.add(u));
    const i0 = units[c.u0].first, i1 = units[c.u1].last;
    // A little air either side, never into the word before or after (some voices leave almost no gap).
    const from = Math.max(0, words[i0].start - V.lead, words[i0 - 1]?.end ?? 0);
    const to = Math.min(duration, words[i1].end + V.tail, words[i1 + 1]?.start ?? Infinity);
    out[c.q] = { from: round(from), to: round(to) };
  }
  return out;
}

/** The film's time for a time in the doctor's edited speech: every card at or before it comes first. */
export function toFinal(cards: MythCard[], t: number, side: "start" | "end" = "start"): number {
  let shift = 0;
  for (const c of cards) if (side === "start" ? c.at <= t + 0.001 : c.at < t - 0.001) shift += c.length;
  return round(t + shift);
}

/** Each card's start and end in the film. */
export function cardTimes(cards: MythCard[]): { card: MythCard; start: number; end: number }[] {
  let shift = 0;
  return cards.map((c) => {
    const start = round(c.at + shift);
    shift += c.length;
    return { card: c, start, end: round(start + c.length) };
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** An answer shorter than this after a row of the planning sheet means the row is not a myth (the opening line). */
const MIN_PLANNED_ANSWER = 2;
/** "To the end of the recording" for the last answer (capped at the recording's length). */
const TO_THE_END = 24 * 3600;

type SheetRow = { from: number; to: number | null; text: string; slides?: { from: number | null }[]; clip?: string; clipStart?: number | null };
type Sheet = { blocks: SheetRow[] } | null;

/** Rows this long on average (seconds) are whole answers: a doctor reads a myth in 3–6 s. */
const ANSWER_ROW = 10;

/**
 * Whether the sheet's times are the answers themselves ("C7470: 0:01-0:27 | Which Vaccines Should Adults Take? | Slide 1
 * (0:16-0:18)", 2026-12-15: only the questions are given, read by the question voice), not the doctor reading the myth.
 */
function rowsAreAnswers(rows: SheetRow[]): boolean {
  const timed = rows.filter((b) => b.to !== null);
  if (!timed.length) return false;
  if (timed.some((b) => b.slides?.some((s) => s.from !== null && s.from > b.from && s.from < b.to!))) return true;
  return timed.reduce((s, b) => s + b.to! - b.from, 0) / timed.length >= ANSWER_ROW;
}

/**
 * A planned answer fitted to what is said (the sheet's times are whole seconds): a word or sentence the times cut is
 * kept whole, up to 1 s; the question itself, read aloud first, is left out (the card has just asked it).
 */
function fitAnswer(answer: { from: number; to: number }, text: string, words: Word[], limits: { from: number; to: number }) {
  let { from, to } = answer;
  const inside = words.filter((w) => w.end > from && w.start < to);
  if (!inside.length) return answer;
  from = Math.max(limits.from, Math.min(from, Math.max(inside[0].start - 0.15, from - 1)));
  const asked = questionReadings(inside, text).find((r) => r.first <= 2 && /\?$/.test(inside[r.last].text));
  const after = asked && inside[asked.last + 1];
  if (after) from = Math.max(inside[asked.last].end, after.start - 0.15);
  let last = words.indexOf(inside.at(-1)!);
  for (let k = last; k < words.length && words[k].end <= to + 1 && (k === last || words[k].start - words[k - 1].end < 0.3); k++)
    if (ends(words[k])) {
      last = k;
      break;
    }
  if (words[last].end + 0.15 > to) to = Math.min(limits.to, words[last + 1]?.start ?? Infinity, words[last].end + 0.15);
  return { from: round(from), to: round(Math.max(to, from)) };
}

/**
 * The myths a Myth vs Fact planning sheet lists. Either each row's time is the answer itself (rowsAreAnswers), fitted to
 * the transcript when there is one; or the doctor reads the row's text at its time and the answer is the rest, up to
 * the next row (the last, to the end of the recording). In the second kind a row followed by under 2 s before the next
 * is the doctor's opening line ("What are the common questions about mammography?"), not a myth. A row in a camera file
 * that is not there has no answer.
 */
export function mythsFromPlan(plan: Sheet, words: Word[] | null = null): MythQuestion[] {
  const rows = (plan?.blocks ?? []).filter((b) => b.text.trim());
  // Several camera files, not joined yet: in the sheet's order (their times start again in each file).
  if (!rows.some((b) => b.clip)) rows.sort((a, b) => a.from - b.from);
  const name = (b: SheetRow) => b.text.trim().slice(0, 300);
  if (rowsAreAnswers(rows))
    return rows.map((b, i) => {
      if (b.clipStart === null) return { text: name(b) };
      const answer = { from: b.from, to: b.to ?? rows[i + 1]?.from ?? TO_THE_END };
      const placed = !b.clip || b.clipStart !== undefined;
      const before = rows[i - 1], next = rows[i + 1];
      const limits = { from: Math.max(b.clipStart ?? 0, before?.to ?? 0), to: next && next.clipStart !== null ? Math.max(answer.to, next.clip !== b.clip ? (next.clipStart ?? next.from) : next.from) : Infinity };
      return { text: name(b), answer: placed && words?.length ? fitAnswer(answer, b.text, words, limits) : answer };
    });
  return rows.flatMap((b, i) => {
    if (b.clipStart === null) return [{ text: name(b) }];
    const from = b.to ?? b.from;
    const to = rows[i + 1]?.from ?? TO_THE_END;
    if (to - from < MIN_PLANNED_ANSWER) return [];
    return [{ text: name(b), answer: { from, to } }];
  });
}

/** Questions as typed, each given its planned answer when it is a row of the sheet (same words); else none. */
export function withPlannedAnswers(texts: string[], plan: Sheet, words: Word[] | null = null): MythQuestion[] {
  const planned = mythsFromPlan(plan, words);
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return texts.map((text) => {
    const row = planned.find((p) => key(p.text) === key(text));
    return row?.answer ? { text, answer: row.answer } : { text };
  });
}
