import { DEVANAGARI, visibleLength } from "@/lib/subtitle-language";
import { BGCUT_BAND } from "./broll-frame";
import type { Word } from "@/lib/media/transcribe";
import { fontFor } from "./fonts";
import { advance, glyphRun, pathData, rasterSvg, type Raster } from "./text";
import type { Segment } from "./timeline";

/**
 * BG cut (from public/brand/BgCutSample.mp4, Fortis Hospital Mulund, 48 s, 25 fps): the doctor cut out of the room;
 * b-roll pictures fill the top of the frame behind the doctor and fade into the room; word-by-word captions in Times
 * New Roman; the designed poster first. Its fonts and look are its own (except the name plate: the Shorts one, as
 * the editors asked). See docs/house-style.md, "BG cut".
 */
export const BGCUT = {
  /** The opening poster (the edit's thumbnail) holds this long; the sample's is 4.9 s. */
  poster: 4.9,
  /** B-roll: covers the frame from the top down to `bottom`, solid to `solid`, then fading into the room. */
  broll: { ...BGCUT_BAND, slideIn: 0.16 },
  caption: {
    baseline: 1172,
    maxWidth: 980,
    /**
     * The phrase's key word: Georgia Bold, large, yellow, set tight (the sample's heavy serif: teardrop "a", ball
     * ends on "r" and "y"; at 120 px and −6 % its "not" is 189 px wide as in the sample, "early" 280 for 281).
     * Its punctuation is white, at its size (sample "early.": a white full stop 17 px across).
     */
    hero: { size: 120, color: "#FBFF4E", tracking: -0.06 },
    /** The other words: Times New Roman, white, set tight (sample "causes pain." 350 px wide, "most" ≈ 104: 58 px). */
    word: { size: 58, color: "#FFFFFF", tracking: -0.05 },
    /**
     * Space between words, as a share of the small words' size: between small words a normal space; into the key
     * word a little less ("most patients": 7 px); out of it almost none ("patients don't", "not true." nearly touch).
     */
    gap: { words: 0.16, intoHero: 0.12, outOfHero: 0.03 },
    /**
     * The key word's first frame (sample 8.64 s "not", 11.48 "Lumps", 16.40 "early"): smaller and half see-through,
     * just after the words already up, which have not moved yet. The next frame it is full and the line re-centres.
     * Other words simply appear, whole.
     */
    pop: { scale: 0.6, opacity: 0.5 },
    /**
     * In a line that starts with its key word (sample "Early stage", "Most Breast", "today, that"), each word but the
     * last fades to a ghost once it has been said: from just after its end, over four frames, keeping its place
     * ("Most" heard to 10.33 s, fading 10.38–10.58, faint until the line goes). Lines starting with small words stay
     * whole ("That is not true.", "So, let me tell"). The yellow key word never fades (the editors, 2026-12-08).
     */
    dim: { after: 0.05, over: 0.16, to: 0.22 },
    /**
     * Soft shadows well below the letters, so the words stand off the white coat (sample "early.": about 9 px down,
     * 3 px right, widely blurred, light); the small words' smaller.
     */
    shadow: { hero: { dx: 3, dy: 9, blur: 7, opacity: 0.65 }, word: { dx: 2, dy: 4, blur: 3.5, opacity: 0.55 } },
    /**
     * In time with the voice (sample 14–17 s, word starts from forced alignment): each word is up one frame before
     * it is heard ("come" 15.40 on screen, heard 15.45); the key word starts popping two frames early, so it is full
     * size as it is said ("early" 16.40 → heard 16.59). The line clears 0.15 s after its last word ends, so pauses
     * are bare ("early." gone by 16.8 s, "So," at 17.9 s).
     */
    sync: { lead: 0.04, heroLead: 0.08, tail: 0.15 },
  },
} as const;

/** A caption phrase: its words (film seconds) and which one is the key word. */
export type CaptionPhrase = { words: { text: string; start: number; end?: number }[]; hero: number; end: number };

const STOP = new Set([
  "a", "an", "the", "is", "are", "was", "be", "of", "to", "in", "on", "for", "and", "or", "it", "its", "that", "this", "these", "those", "do", "does",
  "can", "you", "your", "i", "we", "so", "just", "with", "at", "by", "as", "if", "then", "there", "their", "they", "he", "she", "his", "her", "will",
  "would", "should", "have", "has", "had", "also", "but", "very", "what", "which", "who", "when", "how", "from", "into", "about", "like",
  "it's", "that's", "there's", "i'm", "you're", "we're", "they're", "let's", "on", "up", "out", "my", "our", "me",
]);
const NEGATION = /^(not|no|never|none|nothing)$/i;
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9%']/g, "");

/** The phrase's key word: a "not" when there is one ("That is NOT true."), else its longest word that carries meaning. */
export function heroWord(words: string[]): number {
  const neg = words.findIndex((w) => NEGATION.test(bare(w)));
  if (neg >= 0) return neg;
  let best = 0, score = -1;
  words.forEach((w, i) => {
    const b = bare(w);
    const s = STOP.has(b) ? b.length / 10 : DEVANAGARI.test(w) ? visibleLength(w) : b.length;
    if (s > score) [best, score] = [i, s];
  });
  return best;
}

/**
 * Captions as the sample shows them: one to three words at a time, each word appearing as it is said, the key word
 * large. A new phrase after a full stop or comma, a pause, or when the line would be too wide. `out` maps raw seconds
 * to the film; phrases never run across `breaks` (cuts to b-roll do not break them).
 */
export function captionPhrases(words: Word[], segments: Segment[], out: (raw: number) => number, breaks: number[] = []): CaptionPhrase[] {
  const C = BGCUT.caption;
  const kept = words.filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  const phrases: CaptionPhrase[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const texts = cur.map((w) => w.text);
    const hero = heroWord(texts);
    const S = C.sync;
    phrases.push({ words: cur.map((w, i) => ({ text: w.text, start: round(out(w.start) - (i === hero ? S.heroLead : S.lead)), end: round(out(w.end)) })), hero, end: round(out(cur.at(-1)!.end)) });
    cur = [];
  };
  for (const w of kept) {
    const prev = cur.at(-1);
    if (prev) {
      const texts = [...cur, w].map((x) => x.text);
      const wide = phraseWidth(texts, heroWord(texts)) > C.maxWidth;
      const crosses = breaks.some((b) => out(prev.end) <= b + 0.001 && out(w.start) >= b - 0.001);
      if (cur.length >= 3 || /[.,?!;:।]$/.test(prev.text) || out(w.start) - out(prev.end) > 0.5 || wide || crosses) flush();
    }
    cur.push(w);
  }
  flush();
  readable(phrases, breaks);
  phrases.forEach((p, i) => {
    // Words in order (a key word's earlier start never comes before the word ahead of it), the first not before the
    // last phrase has gone.
    const before = phrases[i - 1];
    p.words.forEach((w, k) => {
      const floor = k ? p.words[k - 1].start : before ? before.words.at(-1)!.start + 0.02 : 0;
      if (w.start < floor) w.start = round(floor);
    });
  });
  // Each phrase clears just after its last word, and before the next one starts.
  phrases.forEach((p, i) => {
    const next = phrases[i + 1];
    const cap = Math.min(next ? next.words[0].start : Infinity, ...breaks.filter((b) => b > p.words[0].start + 0.01));
    p.end = round(Math.min(cap, Math.max(p.words.at(-1)!.start + 0.1, p.end + C.sync.tail)));
  });
  return phrases;
}

/**
 * Readable without falling behind the voice, from the sample (8–20 s): fast speech is shown as longer phrases of up
 * to four words ("That is the reason", "most patients don't", "So, let me"), so a phrase is up for about 0.8 s, never
 * one joined across a full stop. No word ever waits: each comes in as it is said (an earlier version held phrases
 * back up to 0.35 s; the editors asked for the words in time with the doctor).
 */
export const READABLE = { minShow: 0.8, maxWords: 4 } as const;

/** Makes fast stretches readable (READABLE): joins phrases that would be up too briefly. */
function readable(phrases: CaptionPhrase[], breaks: number[]) {
  const R = READABLE;
  const start = (p: CaptionPhrase) => p.words[0].start;
  const crossesBreak = (a: CaptionPhrase, b: CaptionPhrase) => breaks.some((x) => a.end <= x + 0.001 && start(b) >= x - 0.001);
  // 1. Join: a phrase shown for too short a time takes in the next one.
  for (let i = 0; i < phrases.length - 1; ) {
    const p = phrases[i], next = phrases[i + 1];
    const shown = start(next) - start(p);
    const texts = [...p.words, ...next.words].map((w) => w.text);
    const canJoin =
      shown < R.minShow &&
      texts.length <= R.maxWords &&
      !/[.?!।]$/.test(p.words.at(-1)!.text) &&
      !crossesBreak(p, next) &&
      phraseWidth(texts, heroWord(texts)) <= BGCUT.caption.maxWidth;
    if (!canJoin) {
      i++;
      continue;
    }
    // The joined phrase's key word may change: its lead goes with it (the old key word loses its extra frame).
    const hero = heroWord(texts);
    const S = BGCUT.caption.sync;
    const words = [...p.words, ...next.words].map((w, k) => {
      const was = k < p.words.length ? k === p.hero : k - p.words.length === next.hero;
      return { ...w, start: round(w.start + (was ? S.heroLead : S.lead) - (k === hero ? S.heroLead : S.lead)) };
    });
    phrases.splice(i, 2, { words, hero, end: next.end });
  }
}

/** One look of a phrase on screen: from `start` to `end`, its first `shown` words, whether the newest (the key word) is
 * on its pop-in frame, and each shown word's opacity. */
export type PhraseState = { start: number; end: number; shown: number; pop: boolean; alpha: number[] };

/** Whether a phrase's said words fade to ghosts (BGCUT.caption.dim): when it starts with its key word. */
export const dimsWords = (p: CaptionPhrase) => p.hero === 0 && p.words.length > 1;

/**
 * Every look a phrase takes, in order (`frame` seconds a frame), as in the sample: each word comes in whole at its
 * start and the line re-centres at once; the key word has one small, faint frame first; in lines that start with the
 * key word, said words fade to ghosts; the line goes all at once. Looks under half a frame are dropped.
 */
export function phraseStates(p: CaptionPhrase, frame: number): PhraseState[] {
  const { dim } = BGCUT.caption;
  const appear = p.words.map((w) => w.start);
  const popEnd = round(appear[p.hero] + frame);
  const times = new Set<number>([...appear, p.end, popEnd]);
  const fades = dimsWords(p)
    ? p.words.slice(0, -1).flatMap((w, i) => (w.end === undefined || i === p.hero ? [] : [{ i, from: round(Math.max(w.end + dim.after, appear[i + 1] ?? 0)) }]))
    : [];
  const steps = Math.ceil(dim.over / frame - 1e-6);
  for (const f of fades) for (let k = 0; k <= steps; k++) times.add(round(f.from + k * frame));
  const at = [...times].filter((t) => t >= appear[0] - 1e-6 && t <= p.end + 1e-6).sort((a, b) => a - b);
  const look = (t: number) => {
    const shown = appear.filter((a) => a <= t + 1e-6).length;
    const popping = shown - 1 === p.hero && t < popEnd - 1e-6;
    const alpha = p.words.slice(0, shown).map((_, i) => {
      const f = fades.find((x) => x.i === i);
      if (!f || t < f.from - 1e-6) return 1;
      const k = Math.min(1, Math.round((t - f.from) / frame + 1) / (steps || 1));
      return round(1 - (1 - dim.to) * k);
    });
    return { shown, pop: popping, alpha };
  };
  const out: PhraseState[] = [];
  for (let i = 0; i < at.length - 1; i++) {
    const [start, end] = [at[i], at[i + 1]];
    if (end - start < frame / 2) continue;
    const l = look(start);
    if (!l.shown) continue;
    const last = out.at(-1);
    const same = last && last.shown === l.shown && last.pop === l.pop && last.alpha.join() === l.alpha.join();
    if (last && same && Math.abs(last.end - start) < 1e-6) last.end = end;
    else out.push({ start, end, ...l });
  }
  return out;
}

const sizeOf = (hero: boolean) => (hero ? BGCUT.caption.hero : BGCUT.caption.word);
const fontOf = (hero: boolean) => fontFor(hero ? "bgCutWord" : "bgCutText").font;

/** Width of a run of letters in one style, with the sample's tight letter spacing. */
function runWidth(text: string, hero: boolean): number {
  const s = sizeOf(hero);
  // Joined letters (Hindi, Marathi) take no letter spacing.
  if (DEVANAGARI.test(text)) return advance(fontOf(hero), text, s.size);
  return advance(fontOf(hero), text, s.size) + s.tracking * s.size * Math.max(0, Array.from(text).length - 1);
}

/** The key word's letters and its trailing punctuation, which is drawn white ("early" + "."). */
const heroParts = (text: string): [string, string] => {
  const m = /^(.*?[^.,!?;:…"'”’)।]?)([.,!?;:…"'”’)।]*)$/u.exec(text);
  return m && m[1] ? [m[1], m[2]] : [text, ""];
};

/** Width of one word, in its style (the key word's punctuation is at its size, only white). */
const wordWidth = (text: string, hero: boolean): number => runWidth(text, hero);

/** The space before word `i` of a phrase whose key word is `hero`. */
function gapBefore(i: number, hero: number): number {
  const g = BGCUT.caption.gap;
  return (i === hero ? g.intoHero : i - 1 === hero ? g.outOfHero : g.words) * BGCUT.caption.word.size;
}

export function phraseWidth(texts: string[], hero: number): number {
  return texts.reduce((w, t, i) => w + wordWidth(t, i === hero) + (i ? gapBefore(i, hero) : 0), 0);
}

/** A run of letters in one style as outlines, letter by letter with the tight spacing. */
function wordPath(text: string, hero: boolean, x: number, baseline: number): string {
  const s = sizeOf(hero);
  const font = fontOf(hero);
  if (DEVANAGARI.test(text)) return pathData(glyphRun(font, text, x, baseline, s.size).path);
  let at = x;
  const parts: string[] = [];
  for (const ch of Array.from(text)) {
    if (ch.trim()) parts.push(pathData(glyphRun(font, ch, at, baseline, s.size).path));
    at += advance(font, ch, s.size) + s.tracking * s.size;
  }
  return parts.join("");
}

/** Where each of the phrase's first `shown` words starts and how wide it is, the line centred on the frame (it
 * re-centres as each word arrives: "That", then "That is", then "That is NOT true."). */
export function phraseLayout(texts: string[], hero: number, shown: number): { text: string; big: boolean; x: number; width: number }[] {
  const visible = texts.slice(0, shown);
  const h = hero < shown ? hero : -1;
  let x = 540 - phraseWidth(visible, h) / 2;
  return visible.map((text, i) => {
    if (i) x += gapBefore(i, h);
    const big = i === hero;
    const width = wordWidth(text, big);
    const at = { text, big, x, width };
    x += width;
    return at;
  });
}

/**
 * The phrase's first `shown` words as one picture. `pop`: the newest word (the key word) is on its first frame, drawn
 * small and faint just after the words before it, which stay where they were. `alpha`: each word's opacity (ghosts).
 */
export function phraseRaster(texts: string[], hero: number, shown: number, look: { pop?: boolean; alpha?: number[] } = {}): Raster {
  const C = BGCUT.caption;
  const popping = !!look.pop && hero === shown - 1;
  const placed = popping ? phraseLayout(texts, hero, shown - 1) : phraseLayout(texts, hero, shown);
  if (popping) {
    const width = wordWidth(texts[hero], true);
    const prev = placed.at(-1);
    const w = width * C.pop.scale;
    const x = prev ? prev.x + prev.width + gapBefore(hero, hero) : 540 - w / 2;
    placed.push({ text: texts[hero], big: true, x, width });
  }
  const paths = placed.map(({ text, big, x }, i) => {
    let g: string;
    if (!big) g = `<path d="${wordPath(text, false, x, C.baseline)}" fill="${C.word.color}" filter="url(#shw)"/>`;
    else {
      // The key word large and yellow; its punctuation white, at its size, just after it.
      const [core, tail] = heroParts(text);
      const coreW = runWidth(core, true);
      g =
        `<path d="${wordPath(core, true, x, C.baseline)}" fill="${C.hero.color}" filter="url(#shh)"/>` +
        (tail ? `<path d="${wordPath(tail, true, x + coreW + C.hero.tracking * C.hero.size, C.baseline)}" fill="${C.word.color}" filter="url(#shh)"/>` : "");
    }
    let opacity = look.alpha?.[i] ?? 1;
    if (popping && i === hero) {
      opacity *= C.pop.opacity;
      const s = C.pop.scale.toFixed(3);
      g = `<g transform="translate(${x.toFixed(1)} ${C.baseline}) scale(${s}) translate(-${x.toFixed(1)} -${C.baseline})">${g}</g>`;
    }
    return opacity < 1 ? `<g opacity="${opacity.toFixed(2)}">${g}</g>` : g;
  });
  const top = C.baseline - C.hero.size * 0.95;
  const shadow = (id: string, s: { dx: number; dy: number; blur: number; opacity: number }) =>
    `<filter id="${id}" x="-20%" y="-40%" width="140%" height="190%"><feDropShadow dx="${s.dx}" dy="${s.dy}" stdDeviation="${s.blur}" flood-color="#000" flood-opacity="${s.opacity}"/></filter>`;
  return rasterSvg(`<defs>${shadow("shh", C.shadow.hero)}${shadow("shw", C.shadow.word)}</defs>${paths.join("")}`, {
    x1: 10,
    y1: top - 20,
    x2: 1070,
    y2: C.baseline + C.hero.size * 0.32 + 40,
  });
}

/** The b-roll's mask: white (shown) from the top to `solid`, fading to black (the room) at `bottom`. */
export function brollFadeRaster(): Raster {
  const B = BGCUT.broll;
  return rasterSvg(
    `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="${B.bottom}" gradientUnits="userSpaceOnUse">` +
      `<stop offset="${(B.solid / B.bottom).toFixed(3)}" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs>` +
      `<rect width="1080" height="${B.bottom}" fill="url(#f)"/>`,
    { x1: 2, y1: 2, x2: 1078, y2: B.bottom - 2 },
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;
