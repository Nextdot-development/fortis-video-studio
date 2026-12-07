import { findHospital } from "@/lib/brand/hospitals";
import { DASH, TIME, parseTime } from "./time";
import { SCRIPT_TEXT, type Block, type DocContent, type Plan, type Run, type Slide } from "./types";

const RANGE = new RegExp(String.raw`^[\[(]?\s*(${TIME})${DASH}(${TIME})\s*[\])]?\.?(?:\s+(.*))?$`);
const SINGLE = new RegExp(String.raw`^[\[(]?\s*(${TIME})\s*[\])]?\.?\s+(?![-–—])(.+)$`);
const START = new RegExp(String.raw`^start${DASH.replace("[-–—]", "[-–—:]")}(${TIME})\s*(?:\((.*)\))?\s*$`, "i");
const END_A = new RegExp(String.raw`^(${TIME})${DASH}end\b\s*(?:\((.*)\))?\s*$`, "i");
const END_B = new RegExp(String.raw`^end${DASH.replace("[-–—]", "[-–—:]")}(${TIME})\s*(?:\((.*)\))?\s*$`, "i");
const CUT = new RegExp(String.raw`^cut\s+(${TIME})${DASH}(${TIME})\s*$`, "i");
const CUT_ROW = /^cut(\s+this)?(\s+part)?\.?$/i;
const TITLE = /^title\s*[-–—:]\s*(.+)$/i;
const CENTER = /^cent(?:er|re)\s*ost\s*[:\-–—]\s*(.+)$/i;
/** "(Intro)", "dr intro", "doctor introduction", "name plate": where the name plate goes, never a name. */
const INTRO = /^\(?\s*(?:(?:dr|doctor)\.?\s*)?(?:intro|introduction|name\s*plate)\s*\)?\.?$/i;
const SLIDE = new RegExp(
  String.raw`(?:b[\s-]?roll\s*)?slides?\s*(\d+)\s*(?:\(([^)]*)\)|[-–—]?\s*(${TIME}${DASH}${TIME}))?`,
  "gi",
);
const HEADER = /^(timestamps?|time|on-?screen text(\s*\(ost\))?|ost|raw\s*(file|video|recording)s?|b[\s-]?rolls?|slides?)$/i;
const SPEAKER = /^(dr|prof|professor)\.?\s+\S/i;
const REG_NO = /^reg(?:istration)?\.?\s*no\.?\s*[-–—:.]?\s*(.+)$/i;
const ORGANISATION = /hospital|fortis|clinic|cent(er|re)|institute|associate|network/i;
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
const SLIDE_LIST = /\b(b[\s-]?roll\s*)?slides?\s*(\d+(?:\s*(?:,|&|\+|\/|\band\b|[-–—]|\bto\b)\s*\d+)+)(?![\d:])/gi;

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
  const linkLabels = new Set(doc.links.map((l) => clean(l.label).toLowerCase()));

  const newBlock = (from: number, to: number | null) => {
    current = { from, to, text: "", keywords: [], bullets: [], slides: [], titleCard: null, intro: false };
    plan.blocks.push(current);
    speakerMode = false;
    endsBold = false;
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
    const t = clean(raw);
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
    if ((m = CUT.exec(t))) return void plan.cuts.push({ from: parseTime(m[1])!, to: parseTime(m[2])! });
    if ((m = RANGE.exec(t))) {
      newBlock(parseTime(m[1])!, parseTime(m[2])!);
      if (m[3]) token(m[3], null);
      return;
    }
    if ((m = SINGLE.exec(t))) {
      newBlock(parseTime(m[1])!, null);
      return token(m[2], null);
    }
    if (current && CUT_ROW.test(t)) {
      const b: Block = current;
      if (b.to !== null) plan.cuts.push({ from: b.from, to: b.to });
      else plan.problems.push({ text: t, reason: "Cut needs a start and an end time" });
      plan.blocks.splice(plan.blocks.indexOf(b), 1);
      current = null;
      return;
    }
    const slides = readSlides(t);
    if (slides) return void addSlides(slides, t);
    if (current && INTRO.test(t)) return void (current.intro = true);
    if (current && (m = CENTER.exec(t))) return void (current.titleCard = clean(m[1]));
    if (SPEAKER.test(t) && !plan.speaker.name) {
      plan.speaker.name = t;
      speakerMode = true;
      current = null;
      return;
    }
    if (speakerMode) {
      if ((m = REG_NO.exec(t))) plan.speaker.regNo = clean(m[1]);
      else if (!plan.speaker.organisation && (findHospital(t) || ORGANISATION.test(t))) plan.speaker.organisation = t;
      else if (!plan.speaker.designation) plan.speaker.designation = t;
      else plan.problems.push({ text: t, reason: "Extra line after the speaker details" });
      return;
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
  // The hospital picks the logo and end screen: from the doctor's hospital line, else anywhere in the document.
  plan.hospital = findHospital(plan.speaker.organisation) ?? findHospital(doc.lines.map((l) => l.cells.map(runsText).join(" ")).join(" "));

  plan.blocks = plan.blocks.filter((b) => {
    if (b.to !== null && b.to <= b.from) {
      plan.problems.push({ text: `${b.from}–${b.to} ${b.text}`.trim(), reason: "End time is not after start time" });
      return false;
    }
    if (!b.text && !b.slides.length && !b.intro && !b.titleCard && !b.bullets.length) {
      plan.problems.push({ text: `Block at ${b.from}s`, reason: "Time with nothing after it" });
      return false;
    }
    b.keywords = [...new Set(b.keywords)];
    return true;
  });
  plan.blocks.sort((a, b) => a.from - b.from);
  for (const c of plan.cuts) if (c.to <= c.from) plan.problems.push({ text: `Cut ${c.from}–${c.to}`, reason: "End time is not after start time" });
  plan.cuts = plan.cuts.filter((c) => c.to > c.from).sort((a, b) => a.from - b.from);

  const paragraphs = plan.blocks.filter((b) => b.text.length > SCRIPT_TEXT).length;
  plan.mode = plan.cuts.length || plan.start || plan.end ? "table" : paragraphs > plan.blocks.length / 2 ? "script" : "table";

  checkTimes(plan);
  return plan;
}

/** Times that cannot work: overlapping blocks and slides that end before they start. */
function checkTimes(plan: Plan) {
  const w = (text: string, reason: string) => plan.warnings.push({ text, reason });
  for (const [i, b] of plan.blocks.entries()) {
    const next = plan.blocks[i + 1];
    if (next && b.to !== null && next.from < b.to) w(b.text || `Block at ${b.from}s`, "Overlaps the next block");
    for (const s of b.slides) if (s.from !== null && s.to !== null && s.to <= s.from) w(`Slide ${s.number}`, "Slide end time is not after its start");
  }
}
