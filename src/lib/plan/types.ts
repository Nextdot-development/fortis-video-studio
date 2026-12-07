import type { HospitalId } from "@/lib/brand/hospitals";

/** A piece of text with one style. */
export type Run = { text: string; bold: boolean };

/** One visual line of the document, split into table cells (a plain paragraph is one cell). */
export type DocLine = { cells: Run[][] };

export type DocLink = { label: string; url: string };

/** What every reader (PDF, DOCX, text, Google Docs) produces. */
export type DocContent = { lines: DocLine[]; links: DocLink[] };

export type Slide = {
  number: number;
  /** Seconds in the raw recording. Null when the slide simply covers its block. */
  from: number | null;
  to: number | null;
  label: string | null;
  /** "Pop up sticker" slides: shown small in empty space instead of full screen. */
  popup: boolean;
};

export type Block = {
  from: number;
  /** Null for a single time ("1:29 Thank you."): it runs to the next pause. */
  to: number | null;
  /** On-screen text (Shorts) or the spoken paragraph (long videos). */
  text: string;
  /** Phrases written in bold: highlighted on screen. */
  keywords: string[];
  bullets: string[];
  slides: Slide[];
  /** "Center OST: …": shown as the title card. */
  titleCard: string | null;
  intro: boolean;
  /** Text size set by the editor for this panel, as a share of the house size (1 = 100 %). */
  size?: number;
};

export type Speaker = {
  name: string | null;
  designation: string | null;
  regNo: string | null;
  organisation: string | null;
};

export type Marker = { time: number; cue: string | null };

export type Problem = { text: string; reason: string };

export type Plan = {
  title: string | null;
  topic: string | null;
  speaker: Speaker;
  hospital: HospitalId | null;
  start: Marker | null;
  end: Marker | null;
  /** Raw-recording ranges to remove. */
  cuts: { from: number; to: number }[];
  /** Sorted by recording time. */
  blocks: Block[];
  /**
   * "table": keep everything between start and end except the cuts (Shorts planning table).
   * "script": keep only the listed time ranges (long-video script).
   */
  mode: "table" | "script";
  links: (DocLink & { kind: "raw" | "broll" | "other" })[];
  problems: Problem[];
  warnings: Problem[];
};

/**
 * Not a limit: a document whose blocks are mostly longer than this is a spoken script (subtitles), not
 * headings. Used only to tell the two kinds of planning document apart.
 */
export const SCRIPT_TEXT = 80;
