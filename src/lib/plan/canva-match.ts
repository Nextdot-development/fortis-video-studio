import { withTitles } from "./centre";
import type { Plan } from "./types";

/**
 * A Canva design downloaded as MP4 with "Download pages as separate files" (the user's request, 2026-12-18): one file
 * per page, in a zip. Browser-safe helpers; the unpacking is media/canva.ts.
 */

export type CanvaPage = {
  /** The page's number in the design, from 1. */
  page: number;
  /** The file in storage/uploads, usable as `{ upload, name }`. */
  upload: string;
  name: string;
  /** A page where nothing moves is kept as a picture, so its b-roll can be any length. */
  kind: "video" | "photo";
};

/** The page number in a file's name: its last number ("My design (3).mp4", "3.mp4", "Page 3.png"); null without one. */
export function pageNumber(name: string): number | null {
  const base = name.split(/[\\/]/).pop()!.replace(/\.[a-z0-9]+$/i, "");
  const all = base.match(/\d+/g);
  return all ? Number(all[all.length - 1]) : null;
}

/** The files in page order: by their page number, then by name (natural order). */
export function inPageOrder<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => (pageNumber(a.name) ?? Infinity) - (pageNumber(b.name) ?? Infinity) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Page n goes to the n-th slide (slides in number order). Returns slide → page, and what was left over either side. */
export function pagesToSlides(pages: CanvaPage[], slides: number[]): { picks: Record<number, CanvaPage>; extraPages: number; slidesWithout: number[] } {
  const order = [...new Set(slides)].sort((a, b) => a - b);
  const picks: Record<number, CanvaPage> = {};
  order.forEach((s, i) => {
    if (pages[i]) picks[s] = pages[i];
  });
  return { picks, extraPages: Math.max(0, pages.length - order.length), slidesWithout: order.slice(pages.length) };
}

export const pageLabel = (p: CanvaPage) => `Canva page ${p.page} (${p.kind === "photo" ? "picture" : "video"})`;

/**
 * The slides a Canva download fills, in number order: the planning document's b-roll slides (a long video's title card
 * pictures are not b-roll and are left out, as on New edit).
 */
export function brollSlides(plan: Plan | null, long: boolean): number[] {
  if (!plan) return [];
  const seen = new Map<number, boolean>();
  for (const b of withTitles(plan).blocks) for (const s of b.slides) if (!seen.has(s.number)) seen.set(s.number, !!b.titleCard);
  return [...seen].filter(([, title]) => !(long && title)).map(([n]) => n).sort((a, b) => a - b);
}
