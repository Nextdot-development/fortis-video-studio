import { findHospital } from "@/lib/brand/hospitals";
import { DASH, TIME, formatTime, parseTime } from "./time";
import { SCRIPT_TEXT, type Block, type DocContent, type Plan, type Run, type Slide } from "./types";

const RANGE = new RegExp(String.raw`^[\[(]?\s*(${TIME})${DASH}(${TIME})\s*[\])]?\.?(?:\s+(.*))?$`);
const SINGLE = new RegExp(String.raw`^[\[(]?\s*(${TIME})\s*[\])]?\.?\s+(?![-–—])(.+)$`);
/** A time alone in its cell ("00:05"), the text in the next cell (2026-12-14: the Eagle syndrome sheet). */
const TIME_ONLY = new RegExp(String.raw`^[\[(]?\s*(${TIME})\s*[\])]?\.?$`);
/** The camera file a time is in, before it: "C7470: 0:01-0:27", "MVI_0012.MP4 0:05". */
export const CLIP_TIME = new RegExp(String.raw`^(?!(?:slides?|b-?roll)\d)([a-z]{1,5}[_-]?\d{3,6})(?:\.[a-z0-9]{2,4})?\s*[:\-–—]?\s*(?=${TIME}(?!\d))`, "i");
const START = new RegExp(String.raw`^start${DASH.replace("[-–—]", "[-–—:]")}(${TIME})\s*(?:\((.*)\))?\s*$`, "i");
const END_A = new RegExp(String.raw`^(${TIME})${DASH}end\b\s*(?:\((.*)\))?\s*$`, "i");
const END_B = new RegExp(String.raw`^end${DASH.replace("[-–—]", "[-–—:]")}(${TIME})\s*(?:\((.*)\))?\s*$`, "i");
const CUT = new RegExp(String.raw`^cut\s+(${TIME})${DASH}(${TIME})\s*$`, "i");
const CUT_ROW = /^cut(\s+this)?(\s+part)?\.?$/i;
const TITLE = /^title\s*[-–—:]\s*(.+)$/i;
const CENTER = /^cent(?:er|re)\s*ost\s*[:\-–—]\s*(.+)$/i;
/** "Centre OST:" alone on its line: the title card's words are on the lines after it (2026-12-14). */
const CENTER_ALONE = /^cent(?:er|re)\s*ost\s*[:\-–—]?$/i;
/** "(Intro)", "dr intro", "doctor introduction", "name plate": where the name plate goes, never a name. */
const INTRO = /^\(?\s*(?:(?:dr|doctor)\.?\s*)?(?:intro|introduction|name\s*plate)\s*\)?\.?$/i;
/** "Voiceover to be used", "Voice over", "VO": the row's question is read by the uploaded voice (Ask the Expert). */
const VOICEOVER = /^(?:voice[\s-]?over|vo)\b(?:\s+(?:to\s+be\s+)?used)?\.?$/i;

/** "Slide 2", "B-roll Slide 2", and "B-roll 2" (2026-12-11: some planning documents call the slides b-roll). */
const SLIDE = new RegExp(
  String.raw`(?:b[\s-]?roll\s*(?:slides?\s*)?|slides?\s*)(\d+)\s*(?:\(([^)]*)\)|[-–—]?\s*(${TIME}${DASH}${TIME}))?`,
  "gi",
);
/** Slides named at the end of a line of on-screen text ("Affects Mood, Memory & Behaviour B-roll 1"). */
const TRAILING_SLIDES = /^(.*\S)\s+((?:b[\s-]?roll|slides?)\s*(?:slides?\s*)?\d+(?:\s*(?:,|&|\+|\/|\band\b)\s*\d+)*)\s*$/i;
/** Column headings. "Pointers" (or "Points", "Key points") is what some documents call the on-screen text. */
const HEADER = /^(time\s*stamps?|time|questions?|myths?|(on-?screen text|ost)(\s*\((ost|on-?screen text)\))?(\s+in\s+[a-z]+)?|pointers?|(key\s*)?points?|raw\s*(file|video|recording)s?|(suggested\s+)?b[\s-]?rolls?|(suggested\s+)?slides?)$/i;
const SPEAKER = /^(dr|prof|professor)\.?\s+\S/i;
/** "Dr Frame", "Dr shot", "Doctor on screen", "Dr talking": show the doctor here (no b-roll), never a name. */
const DR_DIRECTION = /^(?:dr|doctor)\.?\s*(?:frame|shot|on[\s-]*screen|speaking|talking|close[\s-]*up|cam(?:era)?|visual|footage|clip|video|only|face)s?\.?$/i;
const REG_NO = /^reg(?:istration)?\.?\s*no\.?\s*[-–—:.]?\s*(.+)$/i;
/** A hospital line ("Fortis Hospital, Kalyan", "… – A Fortis Associate"); "Associate Consultant" is a designation. */
const ORGANISATION = /hospital|fortis|clinic|cent(er|re)|institute|network/i;
/** A designation ("Associate Consultant- ENT", "Director - Cardiology"). */
const DESIGNATION = /\b(consultant|director|head|surgeon|physician|specialist|professor|chief|senior|associate|attending|registrar|hod|dnb|md|ms|mbbs)\b/i;
const BULLET = /^[●•▪◦‣∙·*-]\s*(.+)$/;
const URL_ONLY = /^https?:\/\/\S+$/i;
const LABELLED_URL = /^([^:/]{1,40}?)\s*[:\-–—]?\s*(https?:\/\/\S+)$/i;

const linkKind = (label: string) =>
  /raw/i.test(label) ? ("raw" as const) : /b[\s-]?roll|slide/i.test(label) ? ("broll" as const) : ("other" as const);

const clean = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
const runsText = (runs: Run[]) => clean(runs.map((r) => r.text).join(""));

function parseRange(s: string): [number, number] | null {
  const m = new RegExp(String.raw`^\s*(${TIME})${DASH}(${TIME})\s*$`).exec(s);
  if (!m) return null;
  return [parseTime(m[1])!, parseTime(m[2])!];
}

/** "Slide 1,2,3", "Slides 1-3", "Slide 1 & 2" (one word "Slide", several numbers, no colon so not a time). */
const SLIDE_LIST = /\b(b[\s-]?roll\s*(?:slides?)?|slides?)\s*(\d+(?:\s*(?:,|&|\+|\/|\band\b|[-–—]|\bto\b)\s*\d+)+)(?![\d:])/gi;

/** Writes a list or range of slides out in full: "Slide 1,2,3" → "Slide 1, Slide 2, Slide 3"; "Slides 2-4" → 2, 3, 4. */
export function expandSlideLists(s: string): string {
  return s.replace(SLIDE_LIST, (_all, _broll: string | undefined, list: string) => {
    const numbers: number[] = [];
    for (const part of list.split(/\s*(?:,|&|\+|\/|\band\b)\s*/i)) {
      const range = /^(\d+)\s*(?:[-–—]|\bto\b)\s*(\d+)$/i.exec(part.trim());
      if (range) {
        const [a, b] = [Number(range[1]), Number(range[2])];
        // A range is only a range when it is short and goes up ("1-3"); anything else is left as written.
        if (b > a && b - a <= 20) for (let k = a; k <= b; k++) numbers.push(k);
        else return _all;
      } else if (/^\d+$/.test(part.trim())) numbers.push(Number(part.trim()));
      else return _all;
    }
    return numbers.map((k) => `Slide ${k}`).join(", ");
  });
}

/** All "Slide n" references in a token, or null if the token is not only slides. */
function readSlides(token: string): Slide[] | null {
  const slides: Slide[] = [];
  const s = expandSlideLists(token);
  const rest = s.replace(SLIDE, (_all, num: string, paren?: string, dashed?: string) => {
    const range = parseRange(paren ?? dashed ?? "");
    const label = !range && paren ? clean(paren) : null;
    slides.push({
      number: Number(num),
      from: range?.[0] ?? null,
      to: range?.[1] ?? null,
      label,
      popup: /pop\s*-?\s*up|sticker/i.test(label ?? ""),
    });
    return " ";
  });
  return slides.length && /^[\s,;&/+|]*(and\s*)?[\s,;&/+|]*$/i.test(rest) ? slides : null;
}

/** The runs of a cell up to `length` characters of its text (the rest, slides named after the text, dropped). */
function trimRuns(runs: Run[], length: number): Run[] {
  const out: Run[] = [];
  let left = length;
  for (const r of runs) {
    if (left <= 0) break;
    out.push({ ...r, text: r.text.slice(0, left) });
    left -= r.text.length;
  }
  return out;
}

function keywordsOf(runs: Run[]): string[] {
  const visible = runs.filter((r) => r.text.trim());
  if (!visible.some((r) => !r.bold)) return [];
  return visible.filter((r) => r.bold).map((r) => r.text.trim().replace(/^[.,;:!?]+|[.,;:!?]+$/g, "")).filter(Boolean);
}

export function parsePlan(doc: DocContent): Plan {
  const plan: Plan = {
    title: null,
    topic: null,
    speaker: { name: null, designation: null, regNo: null, organisation: null },
    hospital: null,
    start: null,
    end: null,
    cuts: [],
    blocks: [],
    mode: "table",
    links: doc.links.map((l) => ({ ...l, kind: linkKind(l.label) })),
    problems: [],
    warnings: [],
  };
  const pre: string[] = [];
  let current: Block | null = null;
  let speakerMode = false;
  let endsBold = false;
  // After a "Centre OST:" line on its own, the block's text is its title card.
  let centreNext = false;
  // The camera file the times are in, from the last row that named one.
  let clip: string | undefined;
  const linkLabels = new Set(doc.links.map((l) => clean(l.label).toLowerCase()));

  const newBlock = (from: number, to: number | null) => {
    current = { from, to, text: "", keywords: [], bullets: [], slides: [], titleCard: null, intro: false, ...(clip ? { clip } : {}) };
    plan.blocks.push(current);
    speakerMode = false;
    endsBold = false;
    centreNext = false;
  };

  const addSlides = (slides: Slide[], raw: string) => {
    if (!current) {
      const timed = slides.find((s) => s.from !== null);
      if (!timed) return plan.problems.push({ text: raw, reason: "B-roll slide without a time" });
      newBlock(timed.from!, timed.to);
    }
    current!.slides.push(...slides);
  };

  const token = (raw: string, runs: Run[] | null) => {
    // "3-:15-3:19": a slip for 3:15.
    let t = clean(raw).replace(/^([\[(]?\s*\d{1,2})\s*[-–—.;]\s*:\s*(\d{2})(?!\d)/, "$1:$2");
    const named = CLIP_TIME.exec(t);
    if (named) {
      clip = named[1].toUpperCase();
      t = t.slice(named[0].length);
    }
    if (!t || HEADER.test(t) || linkLabels.has(t.toLowerCase())) return;
    let m: RegExpExecArray | null = null;
    if (URL_ONLY.test(t) || (m = LABELLED_URL.exec(t))) {
      const [label, url] = m ? [clean(m[1]), m[2]] : [t, t];
      plan.links = plan.links.filter((l) => l.url !== url);
      plan.links.push({ label, url, kind: linkKind(label) });
      return;
    }
    if ((m = START.exec(t))) return void (plan.start = { time: parseTime(m[1])!, cue: m[2] ? clean(m[2]) : null });
    if ((m = END_A.exec(t) ?? END_B.exec(t))) {
      plan.end = { time: parseTime(m[1])!, cue: m[2] ? clean(m[2]) : null };
      current = null;
      return;
    }
    if ((m = TITLE.exec(t))) return void (plan.topic = clean(m[1]));
    if ((m = CUT.exec(t))) return void plan.cuts.push({ from: parseTime(m[1])!, to: parseTime(m[2])!, ...(clip ? { clip } : {}) });
    if ((m = RANGE.exec(t))) {
      newBlock(parseTime(m[1])!, parseTime(m[2])!);
      if (m[3]) token(m[3], null);
      return;
    }
    if ((m = TIME_ONLY.exec(t)) && !speakerMode) {
      newBlock(parseTime(m[1])!, null);
      return;
    }
    if ((m = SINGLE.exec(t))) {
      newBlock(parseTime(m[1])!, null);
      return token(m[2], null);
    }
    if (current && CUT_ROW.test(t)) {
      const b: Block = current;
      if (b.to !== null) plan.cuts.push({ from: b.from, to: b.to, ...(b.clip ? { clip: b.clip } : {}) });
      else plan.problems.push({ text: t, reason: "Cut needs a start and an end time" });
      plan.blocks.splice(plan.blocks.indexOf(b), 1);
      current = null;
      return;
    }
    // Ask the Expert: "Voiceover to be used" in the b-roll column marks the question row.
    if (current && VOICEOVER.test(t)) return void (current.voiceover = true);
    const slides = readSlides(t);
    if (slides) return void addSlides(slides, t);
    if (current && INTRO.test(t)) return void (current.intro = true);
    if (current && (m = CENTER.exec(t))) {
      const b: Block = current;
      // "Centre OST: Slide 1": the title's picture, not its words; those are the row's text (2026-12-21).
      const picture = readSlides(clean(m[1]));
      if (picture) {
        addSlides(picture, t);
        if (b.text) {
          b.titleCard = b.text;
          b.text = "";
        }
        centreNext = true;
        return;
      }
      b.titleCard = clean(m[1]);
      // Its bold words: red on the title card.
      if (runs) b.keywords.push(...keywordsOf(runs).filter((k) => !/^cent(?:er|re)\s*ost/i.test(k)));
      return;
    }
    if (current && CENTER_ALONE.test(t)) return void (centreNext = true);
    // The title card's words, after "Centre OST:" on its own line (a long title may run over more than one line).
    if (current && centreNext && !BULLET.test(t)) {
      const b: Block = current;
      b.titleCard = b.titleCard ? `${b.titleCard} ${t}` : t;
      if (runs) b.keywords.push(...keywordsOf(runs));
      return;
    }
    if (DR_DIRECTION.test(t)) return;
    // The doctor's name: the first "Dr …" line, unless it had no details after it and a later one has (2026-12-11).
    const detailless = !!plan.speaker.name && !plan.speaker.designation && !plan.speaker.organisation && !plan.speaker.regNo;
    if (SPEAKER.test(t) && (!plan.speaker.name || (detailless && !speakerMode))) {
      // A time row holding only the doctor's name and details ("0:01 / Dr Tejas Vispute / Consultant …"): that row is
      // the doctor's introduction, where the name plate goes; it stays in the film (2026-12-14).
      if (current) {
        const b: Block = current;
        if (!b.text && !b.slides.length && !b.titleCard && !b.bullets.length) b.intro = true;
      }
      plan.speaker.name = t;
      speakerMode = true;
      current = null;
      return;
    }
    if (speakerMode) {
      if ((m = REG_NO.exec(t))) plan.speaker.regNo = clean(m[1]);
      else if (!plan.speaker.organisation && (findHospital(t) || ORGANISATION.test(t)) && !(DESIGNATION.test(t) && !/hospital|fortis/i.test(t))) plan.speaker.organisation = t;
      else if (!plan.speaker.designation) plan.speaker.designation = t;
      else plan.problems.push({ text: t, reason: "Extra line after the speaker details" });
      return;
    }
    // On-screen text that ends with its slides: the text, then the slides.
    if (current && (m = TRAILING_SLIDES.exec(t))) {
      const trailing = readSlides(m[2]);
      if (trailing) {
        token(m[1], runs && trimRuns(runs, m[1].length));
        return void addSlides(trailing, m[2]);
      }
    }
    if (current) {
      const b = (BULLET.exec(t) ?? [])[1];
      if (b) current.bullets.push(b);
      else {
        current.text = current.text ? `${current.text} ${t}` : t;
        const visible = (runs ?? []).filter((r) => r.text.trim());
        const kws = runs ? keywordsOf(runs) : [];
        if (endsBold && visible[0]?.bold && kws.length && current.keywords.length) {
          current.keywords.push(`${current.keywords.pop()} ${kws.shift()}`);
        }
        current.keywords.push(...kws);
        endsBold = !!visible.at(-1)?.bold && !/[.,;:!?]$/.test(visible.at(-1)!.text.trim());
      }
      return;
    }
    pre.push(t);
  };

  for (const line of doc.lines) for (const cell of line.cells) token(runsText(cell), cell);

  // Lines before the first block: title, then (if no "Dr …" line was found) name, designation, organisation.
  if (pre.length) {
    plan.title = pre[0];
    const rest = pre.slice(1);
    if (!plan.speaker.name && rest.length) {
      [plan.speaker.name, plan.speaker.designation = null, plan.speaker.organisation = null] = rest;
      for (const extra of rest.slice(3)) plan.problems.push({ text: extra, reason: "Not recognised" });
    } else for (const extra of rest) plan.problems.push({ text: extra, reason: "Not recognised" });
  }
  // "Fortis Hospital , Mulund": no space before a comma on the name plate.
  for (const k of ["name", "designation", "organisation", "regNo"] as const) {
    const v = plan.speaker[k];
    if (v) plan.speaker[k] = v.replace(/\s+([,.;:])/g, "$1");
  }
  // The hospital picks the logo and end screen: from the doctor's hospital line, else anywhere in the document.
  plan.hospital = findHospital(plan.speaker.organisation) ?? findHospital(doc.lines.map((l) => l.cells.map(runsText).join(" ")).join(" "));

  plan.blocks = plan.blocks.filter((b) => {
    if (b.to !== null && b.to <= b.from) {
      // Kept, without an end: worked out when the timeline is made (render/timeline.ts fillEnds).
      plan.warnings.push({
        text: `${formatTime(b.from)}–${formatTime(b.to)} ${b.text}`.trim(),
        reason: "End time is not after start time",
      });
      b.to = null;
      b.noEnd = true;
    }
    if (!b.text && !b.slides.length && !b.intro && !b.titleCard && !b.bullets.length) {
      plan.problems.push({ text: `Block at ${b.from}s`, reason: "Time with nothing after it" });
      return false;
    }
    b.keywords = [...new Set(b.keywords)];
    return true;
  });
  // Rows in the order of their times; with several camera files, each file's rows together, in the sheet's order.
  const files = [...new Set(plan.blocks.map((b) => b.clip))];
  plan.blocks.sort((a, b) => files.indexOf(a.clip) - files.indexOf(b.clip) || a.from - b.from);
  // An introduction row with only its start ("0:01") runs until the next row: the doctor introduces themselves.
  plan.blocks.forEach((b, i) => {
    const next = plan.blocks.slice(i + 1).find((n) => n.clip === b.clip && n.from > b.from);
    if (b.intro && b.to === null && !b.text && next) b.to = next.from;
  });
  for (const c of plan.cuts) if (c.to <= c.from) plan.problems.push({ text: `Cut ${c.from}–${c.to}`, reason: "End time is not after start time" });
  plan.cuts = plan.cuts.filter((c) => c.to > c.from).sort((a, b) => a.from - b.from);

  const paragraphs = plan.blocks.filter((b) => b.text.length > SCRIPT_TEXT).length;
  plan.mode = plan.cuts.length || plan.start || plan.end ? "table" : paragraphs > plan.blocks.length / 2 ? "script" : "table";

  sortLinks(plan);
  checkTimes(plan);
  return plan;
}

const DRIVE = /^https?:\/\/drive\.google\.com\//i;
const DRIVE_FOLDER = /\/folders\//i;

/**
 * A planning document links the raw recording and the b-roll, whatever the links are called (2026-12-11). A link
 * labelled raw, b-roll or with a slide keeps that meaning. Without one labelled raw, of the Drive links left: a link
 * to a single file is the raw recording (b-roll is a folder), else the first in the document; once the raw link is
 * known, another unlabelled Drive link is the b-roll.
 */
function sortLinks(plan: Plan) {
  const loose = plan.links.filter((l) => l.kind === "other" && DRIVE.test(l.url));
  if (!loose.length) return;
  if (!plan.links.some((l) => l.kind === "raw")) {
    const raw = loose.find((l) => !DRIVE_FOLDER.test(l.url) && loose.some((o) => DRIVE_FOLDER.test(o.url))) ?? loose[0];
    raw.kind = "raw";
  }
  // The other Drive links: b-roll when the document does not already have b-roll links of its own.
  if (!plan.links.some((l) => l.kind === "broll")) for (const l of loose) if (l.kind === "other") l.kind = "broll";
}

/** Times that cannot work: overlapping blocks and slides that end before they start. */
function checkTimes(plan: Plan) {
  const w = (text: string, reason: string) => plan.warnings.push({ text, reason });
  for (const [i, b] of plan.blocks.entries()) {
    const next = plan.blocks[i + 1];
    if (next && next.clip === b.clip && b.to !== null && next.from < b.to) w(b.text || `Block at ${b.from}s`, "Overlaps the next block");
    for (const s of b.slides) if (s.from !== null && s.to !== null && s.to <= s.from) w(`Slide ${s.number}`, "Slide end time is not after its start");
  }
}
