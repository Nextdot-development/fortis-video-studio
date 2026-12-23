import type { Word } from "@/lib/media/transcribe";
import { cutOut } from "./cuts";
import { settleThanks } from "./thanks";
import type { Segment } from "./timeline";

type Pause = { start: number; end: number };

/** What a tidy cut takes out. */
export type TidyKind = "pause" | "filler" | "repeat" | "false-start" | "other-voice";
export type TidyCut = { from: number; to: number; kind: TidyKind; text: string };

/** A pause longer than this is shortened. */
export const LONG_PAUSE = 0.7;
/**
 * What is left of a shortened pause: the Fortis editor left about 0.35 s between sentences. Most of it after the
 * last word (the sentence settles) and a little before the next (a breath in).
 */
export const KEEP_PAUSE = { after: 0.2, before: 0.15 };

/** Sounds that carry no words: always cut. "Mm hmm" (agreement) is kept. */
const FILLERS = new Set(["um", "umm", "ummm", "uh", "uhh", "uhm", "uhmm", "er", "erm", "err", "ah", "ahh", "hmm", "hm", "hmmm", "mm", "mmm", "eh"]);
/**
 * Fillers cut only when the editor asks (settings.extraFillers): they carry meaning often enough that cutting them by
 * default changes sentences. A single word goes only next to a comma ("so, the patient", "it was, like, fine"); a
 * phrase always.
 */
const EXTRA_WORDS = new Set(["like", "so", "basically", "actually"]);
const EXTRA_PHRASES = [["you", "know"], ["kind", "of"]];
/** Words people repeat on purpose ("very very", "no no"): never cut as a stutter. */
const DOUBLE_OK = new Set(["very", "really", "that", "had", "is", "no", "yeah", "so", "bye", "well"]);

/** Numbers said as words. */
const NUMBER_WORDS = new Set([
  "zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
  "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
  "hundred", "thousand", "lakh", "lakhs", "crore", "crores", "million", "billion", "half", "quarter", "double", "triple",
]);
/** A number: digits ("24", "4,111", "2.5", "100%") or a number word ("twenty"). */
const isNumber = (w: Word | undefined) => !!w && (/^\d[\d,.:]*%?$/.test(w.text.trim().replace(/[.,;:!?)"']+$/, "")) || NUMBER_WORDS.has(norm(w)));
/** Same number, said exactly the same way. */
const sameNumber = (a: Word, b: Word) => norm(a) === norm(b);
/**
 * Numbers are never cut, except the exact same number said twice by mistake (editors' rule). Whatever a cut would take
 * out of words[from…to), each number in it must be said again exactly in `again` (the words that replace them).
 */
const numbersKept = (words: Word[], from: number, to: number, again: Word[]) =>
  words.slice(from, to).every((w) => !isNumber(w) || again.some((x) => isNumber(x) && sameNumber(w, x)));
/** A word said twice is a stutter only this close together (and with no comma between). */
const STUTTER_GAP = 0.25;
/** Things said to restart a take. The cue goes; the sentence before it too when the next one repeats it. */
const RETAKE_CUES = [["let", "me", "say", "that", "again"], ["let", "me", "start", "over"], ["let", "me", "try", "that", "again"], ["scratch", "that"], ["take", "two"]];
/** Longest unfinished fragment cut as a restart ("He checks the… He checks the blood pressure"). */
const MAX_FRAGMENT = 8;
/** The hesitation before a restart: at least this much silence after the abandoned fragment. */
const RESTART_GAP = 0.15;
/** A filler only has a cut edge with some silence on at least one side; one fused to both neighbours stays. */
const FILLER_GAP = 0.03;
/** A sound heard between two words but not in the transcript (an "um" whisper left out): this long. */
const SOUND = { min: 0.12, max: 1.0, gap: 0.35 };

/** `first`, `last`: where the other person is heard in it, when known: that much always goes. */
export type OtherStretch = Pause & { first?: number; last?: number };

export type TidyOptions = {
  /** Also cut "like", "so", "you know", "basically", "actually", "kind of" (see EXTRA_WORDS). */
  extraFillers?: boolean;
  /** Where only someone off camera is heard (audio.ts findOtherVoices): always cut, whatever the transcript made of it. */
  others?: OtherStretch[];
  /** Cut every pause (2026-12-14, "Cut every pause" in the Cuts tab): from TIGHT_PAUSE, down to a breath (TIGHT_KEEP). */
  tightPauses?: boolean;
};

/** With tightPauses: every pause from this long (seconds) is cut down to a breath. */
export const TIGHT_PAUSE = 0.3;
export const TIGHT_KEEP = { after: 0.08, before: 0.07 };

const norm = (w: Word) => w.text.toLowerCase().replace(/[^a-z0-9']/g, "");
const round = (t: number) => Math.round(t * 1000) / 1000;
const mid = (w: Word) => (w.start + w.end) / 2;
const isFiller = (w: Word) => FILLERS.has(norm(w));
/** A broken-off word: "hyper-", "I—". */
const isFragment = (w: Word) => /[-–—]$/.test(w.text.trim()) && norm(w).length > 0;

/**
 * Whisper sometimes times a word inside the silence before it (the first word of a take, most often): a word that
 * lies inside a measured pause is moved to where the pause ends, when speech resumes, keeping its length (and
 * never past the next word); one that starts in a pause and ends after it starts when the pause ends.
 */
export function settleWords(words: Word[], pauses: Pause[]): Word[] {
  return settleThanks(words, pauses).map((w, i, words) => {
    // Starts in a silence but ends after it: the word really starts when the silence ends.
    const lead = pauses.find((p) => w.start >= p.start - 0.05 && w.start < p.end && w.end > p.end + 0.05 && p.end - p.start > 0.3);
    if (lead) return { ...w, start: round(lead.end) };
    const p = pauses.find((p) => w.start >= p.start - 0.05 && w.end <= p.end + 0.05 && p.end - p.start > 0.3);
    const next = words[i + 1];
    // Only when speech resumes after the pause: the last word of a take stays where whisper put it.
    if (!p || !next || next.start < p.end) return w;
    const start = Math.min(p.end, next.start - 0.02);
    if (start <= w.start) return w;
    return { ...w, start: round(start), end: round(Math.max(start + 0.05, Math.min(start + (w.end - w.start), next.start))) };
  });
}

/**
 * Puts a cut edge in the gap [lo, hi] between two words: inside a pause there if there is one (the point nearest
 * `t`, kept 30 ms from the pause's edges), else at `t` clamped to the gap. It never crosses a word.
 */
function edgeIn(t: number, lo: number, hi: number, pauses: Pause[]): number {
  let best: number | null = null;
  for (const p of pauses) {
    const from = Math.max(lo, p.start + 0.03);
    const to = Math.min(hi, p.end - 0.03);
    if (from > to) continue;
    const at = Math.min(to, Math.max(from, t));
    if (best === null || Math.abs(at - t) < Math.abs(best - t)) best = at;
  }
  return best ?? Math.min(hi, Math.max(lo, t));
}

/**
 * A cut that takes out the words `must` (consecutive, from index `i`) and the silence around them, its edges aimed
 * at `a` and `b` but kept in the gaps next to the words either side, inside a pause where one is.
 */
function cutAround(words: Word[], i: number, must: Word[], a: number, b: number, pauses: Pause[]): { from: number; to: number } | null {
  const prev = words[i - 1];
  const next = words[i + must.length];
  const first = must[0];
  const last = must[must.length - 1];
  const from = edgeIn(a, prev ? prev.end : first.start - 0.3, first.start, pauses);
  const to = edgeIn(b, last.end, next ? next.start : last.end + 0.3, pauses);
  return to - from < 0.08 ? null : { from: round(from), to: round(to) };
}

const endsSentence = (w: Word) => /[.!?]["')\]]?$/.test(w.text.trim());
const hasComma = (w: Word) => /[,;:]["')\]]?$/.test(w.text.trim());
/** Does the phrase `want` (normalised words) start at word i? */
const phraseAt = (words: Word[], i: number, want: string[]) => want.every((x, k) => words[i + k] && norm(words[i + k]) === x);
/** Index of the first word of the sentence word i is in. */
const sentenceStart = (words: Word[], i: number) => {
  let s = i;
  while (s > 0 && !endsSentence(words[s - 1]) && words[s].start - words[s - 1].end < 0.6) s--;
  return s;
};
/** How many words from i are one phrase of two to four words said three times or more in a row (0: none). */
const stuckAt = (words: Word[], i: number) => {
  for (let n = 2; n <= 4; n++) {
    const same = (k: number) => words.slice(i, i + n).every((x, j) => words[k + j] && norm(x) && norm(words[k + j]) === norm(x));
    let times = 1;
    while (same(i + times * n)) times++;
    if (times >= 3) return times * n;
  }
  return 0;
};
/** Words from i to the end of their sentence (its full stop, or a long pause). */
const sentenceFrom = (words: Word[], i: number) => {
  const out: Word[] = [];
  for (let k = i; k < words.length; k++) {
    out.push(words[k]);
    if (endsSentence(words[k]) || (words[k + 1] && words[k + 1].start - words[k].end >= 0.6)) break;
  }
  return out;
};

/**
 * Speech to take out of the kept parts, found in the transcript and the pauses, always keeping the last take:
 * - long pauses, shortened to KEEP_PAUSE;
 * - filler sounds (um, uh, er, hmm…), with the silence around them; not one fused to both neighbours (cutting it
 *   would take part of them), and not "mm hmm" (agreement). Sounds whisper left out of the transcript are found in
 *   the audio: a short sound between two words, with silence on both sides of it;
 * - with `extraFillers`: like, so, basically, actually next to a comma, and "you know", "kind of" always;
 * - stutters: a word said twice within STUTTER_GAP with no comma ("we we built"), not words repeated on purpose
 *   (DOUBLE_OK); a phrase said twice in a row ("it's the it's the");
 * - retakes: a cue ("let me say that again", "scratch that"…) goes, and the sentence before it when the next sentence
 *   repeats at least half its words;
 * - restarts: an unfinished fragment (no full stop, MAX_FRAGMENT words or fewer) followed by a sentence that opens
 *   with the same words; and broken-off words ("hyper-").
 * Two finished sentences that open alike are never cut here: possibleRetakes lists them for the editor.
 */
export function findTidyCuts(heard: Word[], pauses: Pause[], segments: Segment[], opts: TidyOptions = {}): TidyCut[] {
  // A translation (speech in Hindi): its words are near where they are said, not on them, and its repeats are not the
  // speaker's. Only what the sound shows is cut: long pauses and someone off camera. A few sentences translated in an
  // English talk (Hinglish, 2026-12-18) leave the rest tidied by its words.
  const foreign = heard.filter((w) => w.translated || w.lang).length;
  heard = foreign * 2 >= heard.length ? [] : heard.filter((w) => !w.translated && !w.lang);
  const words = settleWords(heard, pauses);
  const kept = (t: number) => segments.some((s) => t >= s.from && t <= s.to);
  const found: TidyCut[] = [];
  /** Cuts words i…j (inclusive) with the silence around them, leaving a short gap between the words either side. */
  const cutWords = (i: number, j: number, kind: TidyKind) => {
    const first = words[i], last = words[j], prev = words[i - 1], next = words[j + 1];
    const a = prev ? Math.max(prev.end + 0.1, first.start - 0.15) : first.start - 0.05;
    const b = next ? Math.min(next.start - 0.05, last.end + 0.15) : last.end + 0.05;
    const cut = cutAround(words, i, words.slice(i, j + 1), a, b, pauses);
    if (cut) found.push({ ...cut, kind, text: words.slice(i, j + 1).map((x) => x.text).join(" ") });
    return !!cut;
  };

  // Long pauses inside a kept part. A word heard inside the pause (too quiet for the level meter) keeps it.
  const longest = opts.tightPauses ? TIGHT_PAUSE : LONG_PAUSE;
  const leave = opts.tightPauses ? TIGHT_KEEP : KEEP_PAUSE;
  for (const p of pauses) {
    if (p.end - p.start <= longest || !kept(p.start) || !kept(p.end)) continue;
    const from = p.start + leave.after;
    const to = p.end - leave.before;
    // Whisper's own timing here (not the settled one): when unsure whether a word was said in the pause, keep it.
    if (heard.some((w) => mid(w) > from && mid(w) < to)) continue;
    found.push({ from: round(from), to: round(to), kind: "pause", text: "" });
  }

  // The person prompting the doctor (2026-12-15), and the silence around them, down to a pause between sentences.
  for (const o of opts.others ?? []) {
    const { from, to } = otherCut(o);
    if (to - from >= 0.08 && segments.some((s) => s.from < to && s.to > from)) found.push({ from, to, kind: "other-voice", text: "" });
  }

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!kept(mid(w))) continue;
    const prev = words[i - 1];
    const next = words[i + 1];

    // "Mm hmm" is agreement, not a filler.
    if (/^(mm|mmm|m)$/.test(norm(w)) && next && /^(hmm|hm)$/.test(norm(next))) {
      i++;
      continue;
    }

    // Filler sound: cut it with the silence around it, leaving a short gap between the words either side. One fused
    // to both neighbours (no silence either side) stays: its cut would take part of them.
    if (isFiller(w)) {
      const before = prev ? w.start - prev.end : Infinity;
      const after = next ? next.start - w.end : Infinity;
      if (before >= FILLER_GAP || after >= FILLER_GAP) cutWords(i, i, "filler");
      continue;
    }

    // Retake cue: the cue goes, and the sentence before it when the next sentence repeats at least half its words.
    const cue = RETAKE_CUES.find((c) => phraseAt(words, i, c));
    if (cue) {
      const j = i + cue.length - 1;
      // The cue's own full stop or comma ("Scratch that.") goes with it.
      const before = prev ? words.slice(sentenceStart(words, i - 1), i) : [];
      const after = sentenceFrom(words, j + 1).map(norm);
      const repeated = before.filter((x) => after.includes(norm(x))).length;
      // …and only if every number in it is said again exactly (a corrected number is the editor's call).
      const again = sentenceFrom(words, j + 1);
      const from = before.length && repeated >= before.length / 2 && numbersKept(words, i - before.length, i, again) ? i - before.length : i;
      cutWords(from, j, "false-start");
      i = j;
      continue;
    }

    // Extra fillers, when asked: "you know", "kind of" always; like/so/basically/actually only next to a comma.
    if (opts.extraFillers) {
      const phrase = EXTRA_PHRASES.find((p) => phraseAt(words, i, p));
      if (phrase) {
        cutWords(i, i + phrase.length - 1, "filler");
        i += phrase.length - 1;
        continue;
      }
      if (EXTRA_WORDS.has(norm(w)) && (hasComma(w) || (prev && hasComma(prev)))) {
        cutWords(i, i, "filler");
        continue;
      }
    }

    // Broken-off word: cut it up to the word that replaces it.
    if (isFragment(w) && next) {
      const cut = cutAround(words, i, [w], w.start - 0.03, next.start - 0.03, pauses);
      if (cut) found.push({ ...cut, kind: "false-start", text: w.text });
      continue;
    }

    // A phrase of two to four words three times or more in a row: whisper stuck on speech it could not make out (Hindi
    // heard as "the vaccine, the vaccine, the vaccine…", 2026-12-15), not a stammer. Real speech is under it: it stays.
    const stuck = stuckAt(words, i);
    if (stuck) {
      i += stuck - 1;
      continue;
    }

    // Restart: an unfinished fragment (MAX_FRAGMENT words or fewer, from the start of a sentence) followed by a
    // sentence that opens with the same words ("He checks the… He checks the blood pressure"). The longest first.
    if (sentenceStart(words, i) === i) {
      let restart = 0;
      for (let n = Math.min(MAX_FRAGMENT, words.length - i - 1); n >= 2; n--) {
        const fragment = words.slice(i, i + n);
        if (fragment.some(endsSentence)) continue;
        // The sentence after it opens with the fragment's first words (two, or all of a two-word fragment)…
        const open = Math.min(2, n);
        if (!fragment.slice(0, open).every((x, k) => words[i + n + k] && norm(x) && norm(x) === norm(words[i + n + k]))) continue;
        // …and goes on past them (a whole sentence, not the fragment said again and left).
        if (sentenceFrom(words, i + n).length <= open) continue;
        // A restart comes after a hesitation: without one it is the same sentence going on ("the heart pumps blood
        // and the heart…", where whisper left out a comma).
        if (words[i + n].start - words[i + n - 1].end < RESTART_GAP) continue;
        // A number in the fragment must be said again exactly ("It takes 5… It takes 10 days" is a correction: kept).
        if (!numbersKept(words, i, i + n, sentenceFrom(words, i + n))) continue;
        restart = n;
        break;
      }
      if (restart) {
        const cut = cutAround(words, i, words.slice(i, i + restart), w.start - 0.03, words[i + restart].start - 0.03, pauses);
        if (cut) {
          found.push({ ...cut, kind: "repeat", text: words.slice(i, i + restart).map((x) => x.text).join(" ") });
          i += restart - 1;
          continue;
        }
      }
    }

    // Stutter: a phrase said twice in a row (the longest first: "it's the it's the" is one cut), or a word said twice
    // within STUTTER_GAP with no comma between ("we we built").
    for (let n = Math.min(MAX_FRAGMENT, Math.floor((words.length - i) / 2)); n >= 1; n--) {
      const first = words.slice(i, i + n);
      const second = words.slice(i + n, i + 2 * n);
      if (first.some((x, k) => !norm(x) || norm(x) !== norm(second[k]))) continue;
      if (n === 1 && DOUBLE_OK.has(norm(w))) break;
      if (n === 1 && (second[0].start - w.end >= STUTTER_GAP || hasComma(w))) break;
      // Numbers: only the exact same number said twice by mistake, never one inside a run of numbers (a phone number
      // "022 4111 4111", digits read out "two two zero"), where a repeat is meant.
      if (first.some(isNumber) && (isNumber(words[i - 1]) || isNumber(words[i + 2 * n]))) break;
      // The first ends a sentence: the next one starts with the same words on purpose ("…causes diabetes.
      // Diabetes and obesity…"); cutting it left half a sentence.
      if (endsSentence(first[n - 1])) break;
      // A restart is said straight away: a long silence between the two means they belong to different sentences.
      if (second[0].start - first[n - 1].end > 1.5) break;
      const cut = cutAround(words, i, first, first[0].start - 0.03, second[0].start - 0.03, pauses);
      if (cut) {
        found.push({ ...cut, kind: "repeat", text: first.map((x) => x.text).join(" ") });
        i += n - 1;
      }
      break;
    }
  }

  // Sounds whisper left out of the transcript (most often an "um"): between two words, a short sound with silence on
  // both sides of it. Cut from the middle of the silence before it to the middle of the silence after.
  for (let i = 0; i < words.length - 1; i++) {
    const a = words[i], b = words[i + 1];
    if (b.start - a.end < SOUND.gap || !kept(a.end) || !kept(b.start)) continue;
    const quiet = pauses.filter((p) => p.end > a.end && p.start < b.start).sort((x, y) => x.start - y.start);
    for (let k = 0; k < quiet.length - 1; k++) {
      const s = quiet[k].end, e = quiet[k + 1].start;
      if (e - s < SOUND.min || e - s > SOUND.max) continue;
      const from = (Math.max(quiet[k].start, a.end) + s) / 2;
      const to = (e + Math.min(quiet[k + 1].end, b.start)) / 2;
      if (to - from >= 0.08) found.push({ from: round(from), to: round(to), kind: "filler", text: "(sound)" });
    }
  }

  // In time order, overlaps merged (a filler inside a long pause is one cut).
  found.sort((a, b) => a.from - b.from);
  const out: TidyCut[] = [];
  for (const c of found) {
    const last = out.at(-1);
    if (last && c.from <= last.to + 0.05) {
      last.to = Math.max(last.to, c.to);
      if (c.kind === "other-voice" || last.kind === "other-voice") last.kind = "other-voice";
      else if (c.kind !== "pause") {
        if (last.kind === "pause") last.kind = c.kind;
        last.text = [last.text, c.text].filter(Boolean).join(" ");
      }
    } else out.push({ ...c });
  }
  return withoutIslands(out, segments, words);
}

/** A word left between two cuts is this short at least (seconds): shorter, it is heard as the speech breaking up. */
export const ISLAND = 0.55;
/** Cuts this short around such a word are put back; longer ones stay. */
const ISLAND_CUT = 0.65;

/**
 * Cuts that would leave a scrap of speech on its own (2026-12-22, "Stroke Can Change Your Life In Minutes": "er, then er,
 * any er, facial" became 0.3 s pieces and the voice sounded broken): the short filler and pause cuts either side of it are
 * put back, so the words run on as said. Someone else's voice is always cut.
 */
function withoutIslands(cuts: TidyCut[], segments: Segment[], words: { start: number; end: number }[]): TidyCut[] {
  let list = cuts;
  for (let pass = 0; pass < 4; pass++) {
    const drop = new Set<TidyCut>();
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i], b = list[i + 1];
      const island = b.from - a.to;
      if (island <= 0 || island >= ISLAND || !segments.some((s) => s.from <= a.to && s.to >= b.from)) continue;
      // Only a word left alone; a moment of silence between two cuts is no scrap of speech.
      if (!words.some((w) => (w.start + w.end) / 2 > a.to && (w.start + w.end) / 2 < b.from)) continue;
      const soft = (c: TidyCut) => c.kind !== "other-voice" && c.kind !== "repeat" && c.to - c.from <= ISLAND_CUT;
      if (soft(a) && soft(b)) drop.add(a).add(b);
    }
    if (!drop.size) break;
    list = list.filter((c) => !drop.has(c));
  }
  return list;
}

/**
 * Two finished sentences in a row that open the same way ("It was great. It was fun."): possibly a retake, possibly
 * on purpose, so never cut automatically. Listed (raw seconds) for the editor to listen to and decide.
 */
export function possibleRetakes(heard: Word[], segments: Segment[]): { at: number; first: string; second: string }[] {
  const kept = (t: number) => segments.some((s) => t >= s.from && t <= s.to);
  const sentences: Word[][] = [];
  let cur: Word[] = [];
  for (const w of heard) {
    if (!kept(mid(w))) {
      if (cur.length) sentences.push(cur);
      cur = [];
      continue;
    }
    cur.push(w);
    if (endsSentence(w)) {
      sentences.push(cur);
      cur = [];
    }
  }
  const out: { at: number; first: string; second: string }[] = [];
  for (let k = 1; k < sentences.length; k++) {
    const a = sentences[k - 1], b = sentences[k];
    if (!endsSentence(a.at(-1)!) || !endsSentence(b.at(-1)!) || a.length < 3 || b.length < 3) continue;
    if (b[0].start - a.at(-1)!.end > 3) continue;
    const open = [0, 1].every((n) => norm(a[n]) && norm(a[n]) === norm(b[n]));
    if (open) out.push({ at: round(a[0].start), first: a.map((w) => w.text).join(" "), second: b.map((w) => w.text).join(" ") });
  }
  return out;
}

/** What is cut of a stretch where someone else is heard: all but a breath either side, never leaving any of them. */
export function otherCut(o: OtherStretch): { from: number; to: number } {
  const from = o.start > 0 ? Math.min(o.start + KEEP_PAUSE.after, Math.max(o.start, (o.first ?? Infinity) - 0.03)) : 0;
  const to = Math.max(o.end - KEEP_PAUSE.before, Math.min(o.end, (o.last ?? -Infinity) + 0.03));
  return { from: round(from), to: round(to) };
}

/** Kept parts with the tidy cuts taken out. */
export function applyTidy(segments: Segment[], cuts: { from: number; to: number }[]): Segment[] {
  return cuts.reduce((s, c) => cutOut(s, c.from, c.to), segments);
}

/** Plain name for each kind, for the Cuts tab. */
export const TIDY_LABEL: Record<TidyKind, string> = { pause: "Long pause", filler: "Filler", repeat: "Repeated", "false-start": "False start", "other-voice": "Other voice" };

/**
 * What a cut in the edit is, judged from the words it takes out: a tidy cut (pause, filler, repeat, false start)
 * or null for any other cut (planned or by hand). Lets the Cuts tab label cuts without storing where they came from.
 */
export function tidyKindOf(cut: { from: number; to: number }, words: Word[], others: Pause[] = []): TidyKind | null {
  // Most of it is someone else speaking (a cut at an answer's start reaches a little further).
  const other = others.reduce((s, o) => s + Math.max(0, Math.min(o.end, cut.to) - Math.max(o.start, cut.from)), 0);
  if (other > 0 && other >= (cut.to - cut.from) * 0.8) return "other-voice";
  if (cut.to - cut.from > 3) return null;
  const inside = words.filter((w) => mid(w) >= cut.from && mid(w) <= cut.to);
  if (!inside.length) return "pause";
  if (inside.every(isFiller)) return "filler";
  if (inside.every((w) => isFiller(w) || isFragment(w))) return "false-start";
  // The words cut are said again straight after the cut.
  const after = words.filter((w) => mid(w) > cut.to).slice(0, inside.length);
  if (after.length === inside.length && inside.every((w, k) => norm(w) === norm(after[k]))) return "repeat";
  return null;
}
