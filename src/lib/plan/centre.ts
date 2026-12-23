import type { Plan } from "./types";

const LABEL = /^cent(?:er|re)\s*ost\s*[:\-–—]?\s*/i;

/**
 * Plans read before 2026-12-14 kept "Centre OST:" on its own line as on-screen text ("Centre OST: Breast Cancer
 * Awareness …"): such a block is the title card it labels. Safe for the browser.
 */
export function withCentreTitles(plan: Plan): Plan {
  if (!plan.blocks.some((b) => !b.titleCard && LABEL.test(b.text) && b.text.replace(LABEL, "").trim())) return plan;
  return {
    ...plan,
    blocks: plan.blocks.map((b) =>
      !b.titleCard && LABEL.test(b.text) && b.text.replace(LABEL, "").trim() ? { ...b, titleCard: b.text.replace(LABEL, "").trim(), text: "" } : b,
    ),
  };
}

/** Only slides named, no words ("Slide 1", "Slide 1, 2"). */
const ONLY_SLIDES = /^(?:(?:b[\s-]?roll|slides?)\s*(?:slides?\s*)?\d+[\s,&]*(?:and\s*)?)+$/i;

/**
 * Plans read before 2026-12-21 took "Centre OST: Slide 1" for a title card saying "Slide 1": the slide is the card's
 * picture and the row's text its words. Safe for the browser.
 */
export function withSlideTitles(plan: Plan): Plan {
  const wrong = (b: Plan["blocks"][number]) => !!b.titleCard && !!b.text && ONLY_SLIDES.test(b.titleCard.trim());
  if (!plan.blocks.some(wrong)) return plan;
  return {
    ...plan,
    blocks: plan.blocks.map((b) => {
      if (!wrong(b)) return b;
      const numbers = [...b.titleCard!.matchAll(/\d+/g)].map((m) => Number(m[0])).filter((n) => !b.slides.some((s) => s.number === n));
      return { ...b, titleCard: b.text, text: "", slides: [...numbers.map((number) => ({ number, from: null, to: null, label: null, popup: false })), ...b.slides] };
    }),
  };
}

/** A row whose time was mistyped ("3-:15-3:19 The sudden rise…"), read as part of the line before it: its own row again. */
export function withMistypedTimes(plan: Plan): Plan {
  const slip = /^(.*\S)\s+(\d{1,2})\s*[-–—.;]\s*:\s*(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})\s+(\S.*)$/;
  if (!plan.blocks.some((b) => slip.test(b.text))) return plan;
  return {
    ...plan,
    blocks: plan.blocks.flatMap((b) => {
      const m = slip.exec(b.text);
      if (!m) return [b];
      const from = Number(m[2]) * 60 + Number(m[3]), to = Number(m[4]) * 60 + Number(m[5]);
      if (from < b.from || to <= from) return [b];
      const mine = (text: string) => b.keywords.filter((k) => text.toLowerCase().includes(k.toLowerCase()));
      // Slides are written after the words they go with: with the later row.
      return [{ ...b, text: m[1], keywords: mine(m[1]), slides: [] }, { ...b, from, to, text: m[6], keywords: mine(m[6]) }];
    }),
  };
}

/** Title card pictures for title cards the document gives no slide: slides from here up, one per such card in order. */
export const TITLE_SLIDE_BASE = 1001;

/**
 * Every title card with a slide for its picture: the row's own slide, else TITLE_SLIDE_BASE + its place among the
 * title cards that have none (worked out the same way each time, so nothing needs saving). Safe for the browser.
 */
export function withTitleSlides(plan: Plan): Plan {
  let k = 0;
  if (!plan.blocks.some((b) => b.titleCard && !b.slides.length)) return plan;
  return {
    ...plan,
    blocks: plan.blocks.map((b) => (b.titleCard && !b.slides.length ? { ...b, slides: [{ number: TITLE_SLIDE_BASE + k++, from: null, to: null, label: null, popup: false }] } : b)),
  };
}

/**
 * Plans read before 2026-12-14 dropped a time row holding only the doctor's name and details ("0:01 / Dr Tejas Vispute
 * / …"), noting it as "Time with nothing after it: Block at 1s": it is the doctor's introduction (where the name plate
 * goes), put back here, running to the next row. Safe for the browser.
 */
export function withLostIntro(plan: Plan): Plan {
  if (plan.blocks.some((b) => b.intro) || !plan.speaker.name) return plan;
  const lost = plan.problems.map((p) => (p.reason === "Time with nothing after it" ? /^Block at ([\d.]+)s$/.exec(p.text) : null)).find(Boolean);
  if (!lost) return plan;
  const from = Number(lost[1]);
  const next = plan.blocks.find((b) => b.from > from);
  // Only before the first row (where a doctor introduces themselves).
  if (!next || plan.blocks.some((b) => b.from < from)) return plan;
  const intro = { from, to: next.from, text: "", keywords: [], bullets: [], slides: [], titleCard: null, intro: true };
  return { ...plan, blocks: [intro, ...plan.blocks], problems: plan.problems.filter((p) => p.text !== lost[0]) };
}

/** The plan as the film reads it: an introduction dropped earlier put back, a mistyped time and "Centre OST:" read as text put right, made a title
 * card, and every title card given its slide. */
export const withTitles = (plan: Plan): Plan => withTitleSlides(withSlideTitles(withCentreTitles(withMistypedTimes(withLostIntro(plan)))));

/** The slides that are title card pictures (not b-roll). */
export const titleSlides = (plan: Plan | null): Set<number> => new Set((plan ? withTitles(plan) : null)?.blocks.filter((b) => b.titleCard).flatMap((b) => b.slides.map((s) => s.number)) ?? []);
