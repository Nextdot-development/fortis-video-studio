import { cleanWords } from "@/lib/transcript-clean";
import { cutOut } from "./cuts";
import type { Pause } from "@/lib/media/audio";
import type { Word } from "@/lib/media/transcribe";
import type { Plan } from "@/lib/plan/types";
import { fontFor } from "./fonts";
import type { Caption } from "./myth";
import { advance, glyphRun, linesSvg, pathData, rasterSvg, wrap, type Raster } from "./text";
import { buildTimeline, toOutput, type Segment, type Timeline } from "./timeline";

/**
 * Patient testimonial (from public/brand/patient testimonials.mp4, Fortis Hospital Mulund, 149 s, #VoicesOfRecovery):
 * the patient speaking, their face blurred throughout and their name never shown; what they say as subtitles, a
 * sentence at a time as in the long videos; before/after photos full screen with straight cuts; the #VoicesOfRecovery
 * end card. Its fonts and look are its own. See docs/house-style.md, "Patient testimonial".
 */
export const TESTIMONIAL = {
  /**
   * Subtitles (sample, scaled to 1080 × 1920): dark grey Montserrat Bold, centred in a white box of fixed size
   * (x 127–984, y 1532–1647) whether one line or two. Two lines at 44 px, 53 px apart (baselines 1574 and 1627); a
   * page that fits on one line at 38 px or more stays on one line (centred in the box) rather than wrapping.
   */
  caption: {
    size: 44, minOneLine: 38, color: "#1C1C1C", box: { x1: 127, x2: 984, y1: 1532, y2: 1647, color: "#FFFFFF" },
    baselines: [1574, 1627], maxWidth: 795, lines: 2,
  },
  /** The #VoicesOfRecovery end card holds this long (sample: 4.4 s), the corner logo still on it. */
  endCard: 4.4,
} as const;

/**
 * Long patient testimonial (from public/brand/patient_testimonial_long.mp4, Fortis Hospital Mulund, 1920 × 1080, 4:13):
 * the patient speaking; a white card at the bottom left with their name, where they are from and who treated them
 * (1.3–9.0 s, straight cuts); subtitles a phrase at a time, one line in a see-through black box; the Fortis corner logo;
 * the #VoicesOfRecovery long end card. Its fonts and look are its own. See docs/house-style.md, "Long patient testimonial".
 */
export const TESTIMONIAL_LONG = {
  /**
   * Subtitles: white Poppins Regular 58 ("A couple of weeks ago," 660 px wide, capitals 40 px), one line on baseline
   * 937, centred, in a black box at 50 % (measured: the picture behind at 0.48–0.49 of its brightness) from y 865 to
   * 967 and 14 px either side of the words. A sentence too long for one line is shown a line at a time.
   */
  caption: { size: 58, color: "#FFFFFF", baseline: 937, box: { y1: 865, y2: 967, padX: 14, color: "#000000", opacity: 0.5 }, maxWidth: 1500 },
  /**
   * The patient's card: a white box x 116–960, y 870–1000, words centred on x 527 in Calibri. Name 65 px on baseline
   * 918 ("Ishmail Lahai" 344 px wide); "From Sierra Leone" and "Treated by Dr Jayesh Sardhara" 32 px on 957 and 991.
   * Without the name (the patient kept private), the two small lines alone in a shorter box.
   */
  card: {
    box: { x1: 116, x2: 960, y1: 870, y2: 1000 },
    centerX: 527,
    name: { size: 65, baseline: 918 },
    line: { size: 32, baselines: [957, 991] },
    color: "#000000",
    start: 1.3,
    end: 9.0,
  },
  /** The #VoicesOfRecovery long end card holds this long (sample: 246.5–253 s). */
  endCard: 6.5,
} as const;

export { patientCardLines, patientSettings, type PatientSettings } from "@/lib/patient";

/** The patient's card as a still, or null when it has nothing to say. */
export function patientCardRaster(card: { name: string | null; lines: string[] }): Raster | null {
  if (!card.name && !card.lines.length) return null;
  const C = TESTIMONIAL_LONG.card;
  const { font } = fontFor("testimonialLongCard");
  const rows: { text: string; size: number; baseline: number }[] = [];
  const small = C.line.baselines.slice(C.line.baselines.length - card.lines.length);
  // A name with nothing under it sits in the middle of the box.
  if (card.name) rows.push({ text: card.name, size: C.name.size, baseline: card.lines.length ? C.name.baseline : 955 });
  card.lines.forEach((l, i) => rows.push({ text: l, size: C.line.size, baseline: small[i] }));
  // Without the name, the box closes up round the small lines (same space above them as below).
  const y1 = card.name ? C.box.y1 : Math.min(...rows.map((r) => r.baseline)) - C.line.size - 6;
  // A long name or line widens the box to the right (never past the frame).
  const widest = Math.max(...rows.map((r) => advance(font, r.text, r.size)));
  const x2 = Math.min(1900, Math.max(C.box.x2, C.centerX + widest / 2 + 24));
  const cx = C.centerX + (x2 - C.box.x2) / 2;
  const paths = rows
    .map((r) => `<path fill="${C.color}" d="${pathData(glyphRun(font, r.text, cx - advance(font, r.text, r.size) / 2, r.baseline, r.size).path)}"/>`)
    .join("");
  const box = { x1: C.box.x1, y1, x2, y2: C.box.y2 };
  return rasterSvg(`<rect x="${box.x1}" y="${box.y1}" width="${box.x2 - box.x1}" height="${box.y2 - box.y1}" fill="#FFFFFF"/>${paths}`, { x1: box.x1 + 2, y1: box.y1 + 2, x2: box.x2 - 2, y2: box.y2 - 2 });
}

/** Long testimonial subtitle pages: a line at a time (the sample's phrases), each fitting the frame. */
export function longPages(text: string): string[] {
  const C = TESTIMONIAL_LONG.caption;
  return wrap(fontFor("testimonialLongText").font, text, C.size, C.maxWidth);
}

/** One long testimonial subtitle: its line centred in a see-through black box. */
export function testimonialLongCaptionRaster(text: string): Raster {
  const C = TESTIMONIAL_LONG.caption;
  const { font } = fontFor("testimonialLongText");
  const w = advance(font, text, C.size);
  const x = 960 - w / 2;
  const box = { x1: Math.round(x - C.box.padX), x2: Math.round(x + w + C.box.padX), y1: C.box.y1, y2: C.box.y2 };
  const { content } = linesSvg(font, C.size, [{ spans: [{ text, color: C.color }], x, baseline: C.baseline }]);
  return rasterSvg(`<rect x="${box.x1}" y="${box.y1}" width="${box.x2 - box.x1}" height="${box.y2 - box.y1}" fill="${C.box.color}" fill-opacity="${C.box.opacity}"/>${content}`, box);
}

/** Self-introductions: the words after these are the patient's name when they are capitalised. */
const INTRO = /^(i'?m|i am|my name is|this is|name is|myself)$/i;
const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "shri", "smt"]);
const bare = (w: string) => w.toLowerCase().replace(/[^a-z']/g, "");
/** The same name word as spelled in the transcript ("Reshmi" / "Rashmi"): same first letter and close in spelling. */
function sameName(heard: string, name: string): boolean {
  const a = bare(heard), b = bare(name);
  if (a.length < 3 || b.length < 3) return a === b;
  if (a === b) return true;
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 2) return false;
  // Letters in the same places: at most a quarter may differ.
  let diff = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) diff++;
  return diff <= Math.ceil(Math.max(a.length, b.length) / 4);
}

/**
 * The words of a sentence with the patient's name taken out: any word that is (a spelling of) one of their names,
 * and capitalised words straight after "I'm", "my name is" or "this is" (a name even when none was given).
 * Punctuation the name carried moves to the word before it ("I'm Reshmi Dhyani, 24 years old." → "I'm 24 years old.").
 */
export function withoutName(words: string[], name: string | null): string[] {
  return redact(words, name).texts;
}

/** withoutName, also giving which of the words are kept (so each keeps its time). */
export function redact(words: string[], name: string | null): { keep: number[]; texts: string[] } {
  const names = (name ?? "").split(/\s+/).map(bare).filter((n) => n && !TITLES.has(n));
  const out: string[] = [];
  const keep: number[] = [];
  let afterIntro = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const clean = w.replace(/[.,!?;:]+$/, "");
    const capital = /^[A-Z]/.test(clean) && clean !== "I" && !/^I'/.test(clean);
    const isName = names.some((n) => sameName(clean, n)) || (afterIntro && capital) || (TITLES.has(bare(clean)) && i + 1 < words.length && names.some((n) => sameName(words[i + 1], n)));
    const intro = [1, 2, 3].some((k) => i - k + 1 >= 0 && INTRO.test(words.slice(i - k + 1, i + 1).map((x) => x.replace(/[.,!?;:]+$/, "")).join(" ")));
    if (isName) {
      // Keep a full stop or question mark the name ended the sentence with (not a title's dot: "Ms.").
      const end = /[.!?]$/.test(w) && !TITLES.has(bare(clean)) ? w.slice(-1) : "";
      if (end && out.length) out[out.length - 1] = out[out.length - 1].replace(/[,;:]$/, "") + end;
      afterIntro = afterIntro && !/[.,!?;:]$/.test(w);
      continue;
    }
    afterIntro = intro;
    out.push(w);
    keep.push(i);
  }
  // A comma left hanging where the name was ("I'm, 24 years old").
  const texts = out.map((w, i) => (i < out.length - 1 && /^(i'?m|am|is)$/i.test(w.replace(/,$/, "")) ? w.replace(/,$/, "") : w));
  return { keep, texts };
}

/** Sentences of the transcript: a full stop ends one (not a title's: "Dr."), and so does a long pause. */
function sentencesOf(words: Word[]): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    if (cur.length && w.start - cur.at(-1)!.end > 1.2) {
      out.push(cur);
      cur = [];
    }
    cur.push(w);
    if (/[.!?।]$/.test(w.text) && !TITLES.has(bare(w.text))) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

const INTRO_WORD = /^(my|name|is|this|myself)$/i;
const strip = (t: string) => t.replace(/[.,!?;:]+$/, "");

/**
 * Where the patient says their name, cut out of the film (raw seconds), as redact() finds it for the subtitles: each
 * name with the pause around it; "my name is" / "this is" / "myself" with it (they make no sense without it; "I'm"
 * stays: "I'm 24 years old"); a sentence that was only the introduction ("My name is Reshmi.") goes whole.
 */
export function nameCuts(words: Word[], name: string | null): { from: number; to: number }[] {
  const cuts: { from: number; to: number }[] = [];
  for (const s of sentencesOf(words)) {
    const { keep, texts } = redact(s.map((w) => w.text), name);
    if (keep.length === s.length) continue;
    const meaningful = texts.filter((t) => !/^(i'?m|i|am|is|my|name|this|myself)$/i.test(strip(t)));
    if (!meaningful.length) {
      cuts.push({ from: s[0].start, to: s.at(-1)!.end });
      continue;
    }
    const kept = new Set(keep);
    for (let i = 0; i < s.length; i++) {
      if (kept.has(i)) continue;
      let a = i;
      let b = i;
      while (b + 1 < s.length && !kept.has(b + 1)) b++;
      // The introduction right before the name goes with it.
      while (a > 0 && INTRO_WORD.test(strip(s[a - 1].text)) && !/^i'?m$/i.test(strip(s[a - 1].text))) a--;
      const before = s[a - 1] ?? words[words.indexOf(s[0]) - 1];
      const after = s[b + 1] ?? words[words.indexOf(s.at(-1)!) + 1];
      // With the pause either side (up to the words around, a breath left), so no hole is heard.
      const from = before ? Math.max(before.end + 0.04, s[a].start - 0.35) : s[a].start - 0.1;
      const to = after ? Math.min(after.start - 0.04, s[b].end + 0.35) : s[b].end + 0.1;
      cuts.push({ from: Math.max(0, round(from)), to: round(Math.max(to, s[b].end)) });
      i = b;
    }
  }
  return cuts;
}

/** A subtitle's lines and size: one line, shrunk a little if need be, else wrapped at full size. */
export function pageLines(text: string): { lines: string[]; size: number } {
  const C = TESTIMONIAL.caption;
  const { font } = fontFor("testimonialText");
  const width = advance(font, text, C.size);
  if (width <= C.maxWidth) return { lines: [text], size: C.size };
  const shrunk = (C.size * C.maxWidth) / width;
  if (shrunk >= C.minOneLine) return { lines: [text], size: shrunk };
  return { lines: wrap(font, text, C.size, C.maxWidth), size: C.size };
}

/**
 * Subtitles from what the patient says: sentence by sentence (as in the long videos), a sentence too long for two
 * lines split into pages of two lines. Each page shows from its first word; none while b-roll fills the screen. The
 * patient's name is taken out (withoutName); a sentence that was only the name ("My name is Reshmi.") is dropped.
 */
export function testimonialCaptions(
  words: Word[],
  segments: Segment[],
  out: (raw: number) => number,
  name: string | null,
  hidden: { start: number; end: number }[] = [],
  /**
   * `pages`: a sentence's pages (default: the Short's, two lines a page). `redact` false: nothing is taken out (a long
   * testimonial whose patient agreed to be named; a doctor's own words).
   */
  opts: { pages?: (text: string) => string[]; redact?: boolean } = {},
): Caption[] {
  const paginate =
    opts.pages ??
    ((text: string) => {
      const { lines } = pageLines(text);
      const out: string[] = [];
      for (let p = 0; p < lines.length; p += TESTIMONIAL.caption.lines) out.push(lines.slice(p, p + TESTIMONIAL.caption.lines).join(" "));
      return out;
    });
  const kept = words.filter((w) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to));
  const sentences: Word[][] = [];
  let cur: Word[] = [];
  for (const w of kept) {
    if (cur.length && out(w.start) - out(cur.at(-1)!.end) > 1.2) {
      sentences.push(cur);
      cur = [];
    }
    cur.push(w);
    // A full stop ends a sentence, not a title's ("under the care of Dr. Vipin").
    if (/[.!?।]$/.test(w.text) && !TITLES.has(bare(w.text))) {
      sentences.push(cur);
      cur = [];
    }
  }
  if (cur.length) sentences.push(cur);

  const pages: Caption[] = [];
  for (const s of sentences) {
    // Names are taken out word by word so each word keeps its time.
    const { keep, texts } = opts.redact === false ? { keep: s.map((_, i) => i), texts: s.map((w) => w.text) } : redact(s.map((w) => w.text), name);
    const timed = keep.map((i) => s[i]);
    // Nothing left but the introduction ("My name is." once the name is out): no subtitle.
    const meaningful = texts.filter((t) => !/^(i'?m|i|am|is|my|name|this|myself)$/i.test(t.replace(/[.,!?;:]$/, "")));
    if (!meaningful.length || !timed.length) continue;
    // Each page starts when its first word is said.
    let wi = 0;
    for (const text of paginate(texts.join(" "))) {
      const n = text.split(/\s+/).length;
      const first = timed[Math.min(wi, timed.length - 1)];
      const last = timed[Math.min(wi + n - 1, timed.length - 1)];
      pages.push({ start: round(out(first.start)), end: round(out(last.end) + 0.5), text });
      wi += n;
    }
  }
  // Each page stays until the next (at most 0.5 s after its last word); none over b-roll.
  const result: Caption[] = [];
  pages.forEach((p, i) => {
    const next = pages[i + 1];
    let { start, end } = p;
    if (next && end > next.start - 0.04) end = next.start - 0.04;
    for (const h of hidden) {
      if (h.start <= start && h.end > start) start = h.end;
      if (h.start > start && h.start < end) end = h.start;
    }
    if (end - start >= 0.4) result.push({ start: round(start), end: round(end), text: p.text });
  });
  return result;
}

/** One subtitle page: its line or two centred in the fixed white box. */
export function testimonialCaptionRaster(text: string): Raster {
  const C = TESTIMONIAL.caption;
  const B = C.box;
  const { font } = fontFor("testimonialText");
  const { lines: all, size } = pageLines(text);
  const lines = all.slice(0, C.lines);
  const cx = (B.x1 + B.x2) / 2;
  // One line sits in the middle of the box (on the baseline between the two lines' places).
  const capH = (font.charToGlyph("H").getBoundingBox().y2 / font.unitsPerEm) * size;
  const baselines = lines.length === 1 ? [(B.y1 + B.y2) / 2 + capH / 2] : C.baselines;
  const { content } = linesSvg(
    font,
    size,
    lines.map((l, i) => ({ spans: [{ text: l, color: C.color }], x: cx - advance(font, l, size) / 2, baseline: baselines[i] })),
  );
  return rasterSvg(`<rect x="${B.x1}" y="${B.y1}" width="${B.x2 - B.x1}" height="${B.y2 - B.y1}" fill="${B.color}"/>${content}`, B);
}

/** The hospital's #VoicesOfRecovery end card (a still), or null when it has none (its usual end screen is used). */
export async function testimonialEndCard(hospital: string, format: "short" | "long"): Promise<string | null> {
  const { brandFile, manifest } = await import("@/lib/brand/assets");
  const rel = (await manifest()).testimonialEnd?.[hospital]?.[format];
  return rel ? brandFile(rel) : null;
}

/**
 * A patient testimonial's timeline: worked out like a Short (cuts, tidying, b-roll from the planning document), then
 * with no name plate and no on-screen text: the patient's words as subtitles, never their name.
 */
export function testimonialTimeline(input: {
  plan: Plan;
  pauses: Pause[];
  duration: number;
  words: Word[] | null;
  /** The same speech written in Hindi or Marathi, when it has been. */
  spoken?: Word[] | null;
  /** The subtitles' words when not the transcript's: corrected by hand, or in Hindi or Marathi. */
  captionWords?: Word[] | null;
  /** The patient's name (never shown): taken out of the subtitles. */
  name: string | null;
  slidesWithMedia: number[];
  brollLength?: Record<number, number> | null;
  brollAt?: Record<number, { from: number; to: number }> | null;
  segments?: Segment[] | null;
  tidy?: boolean;
  extraFillers?: boolean;
  tightPauses?: boolean;
  /** "long": the long testimonial (TESTIMONIAL_LONG); default the Short. */
  format?: "short" | "long";
  /** Long only: the patient agreed to be named and seen (patientSettings): their name stays in. */
  show?: boolean;
  /** Long only: the card has something to show (patientCardLines), so it is placed and the subtitles wait for it. */
  card?: boolean;
}): Timeline {
  const format = input.format ?? "short";
  const show = format === "long" && input.show === true;
  // The long film starts and ends where the patient does (first word to last), as the long videos do.
  const opts = { ...input, format, plate: false, endsFromWords: format === "long" };
  let t = buildTimeline(opts);
  // The patient's name, when they say it, is cut out of the film too (not only the subtitles).
  const cuts = input.words?.length && !show ? nameCuts(input.words, input.name) : [];
  if (cuts.length) {
    const segments = cuts.reduce((segs, c) => cutOut(segs, c.from, c.to), t.segments);
    if (segments.length) t = buildTimeline({ ...opts, segments, tidy: false });
  }
  const out = (raw: number) => toOutput(t.segments, raw);
  const warnings = [...t.warnings];
  if (!input.words?.length) warnings.push("The recording has no transcript yet, so there are no subtitles.");
  if (!input.name?.trim() && !show) warnings.push("No patient name given: names said after “I'm” or “my name is” are still taken out of the subtitles, but add it to be sure.");
  if (show && !input.name?.trim()) warnings.push("The patient may be named, but no name is given: add it for their card.");
  const C = TESTIMONIAL_LONG.card;
  const card = format === "long" && input.card && t.duration > C.start + 2 ? { start: C.start, end: Math.min(C.end, t.duration - 0.5) } : null;
  // Never past the patient's last words (the end card follows); long: none while their card is up.
  const hidden = [...t.brolls, ...(card ? [card] : []), { start: t.duration, end: Infinity }];
  return {
    ...t,
    panels: [],
    titleCards: [],
    captions: (input.captionWords ?? input.words)?.length
      ? testimonialCaptions(cleanWords((input.captionWords ?? input.words)!), t.segments, out, input.name, hidden, format === "long" ? { pages: longPages, redact: !show } : {})
      : [],
    captionStyle: format === "long" ? "testimonial-long" : "testimonial",
    patientCard: card,
    warnings,
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
