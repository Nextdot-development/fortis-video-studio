import { keyWords, sameWord } from "./cues";
import { expandSlideLists } from "./parse";

type File = { id: string; name: string };

/** Videos and photos (or names with no extension); documents and other files in the folder are never b-roll. */
const MEDIA = /\.(mp4|mov|m4v|avi|mkv|webm|mts|m2ts|mxf|wmv|3gp|jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i;
export const isMedia = (name: string) => MEDIA.test(name) || !/\.[a-z0-9]{2,5}$/i.test(name);

/** Does this file's name (or the subfolder it sits in, "Slide 2 / clip.mp4") say it is for slide `n`? */
function namedFor(name: string, n: number): boolean {
  const named = new RegExp(`(^|[^a-z0-9])(slide|s|broll|b-roll)[\\s_-]*0*${n}(?![0-9])`, "i");
  const leading = new RegExp(`^0*${n}(?![0-9])`);
  return name.split(" / ").some((part) => named.test(part) || leading.test(part));
}

/** Folder file meant for slide `n`, judged by its name ("Slide 2 …", "S02.mp4", "2.mp4", "Slide 2 / clip.mp4"). */
export function folderFileFor(files: File[], n: number): string | null {
  return files.find((f) => isMedia(f.name) && namedFor(f.name, n))?.id ?? null;
}

/** Any number that could be a slide number: a name with one is never matched by order. */
const NUMBERED = /(^|[^a-z0-9])(slide|s|broll|b-roll)?[\s_-]*\d/i;
const NAMED = /(^|[^a-z0-9])(?:slide|s|broll|b-roll)[\s_-]*0*(\d+)(?![0-9])/gi;

/** Slides a folder or file name names outright: "Slide 2", "S02", "Slide 1,2,3". */
const namedSlides = (part: string) => [...expandSlideLists(part.replace(/\.[a-z0-9]{2,5}$/i, "")).matchAll(NAMED)].map((m) => Number(m[2]));
const leadingSlide = (part: string) => /^0*(\d+)(?![0-9])/.exec(part)?.[1];

/**
 * Which slides a folder file is for, judged by its name: the slide its own name gives ("Slide 2 v1.mp4"), else the
 * slide(s) its subfolder is named after ("Slide 1 / 2.mp4" is slide 1's: the 2 is the clip's number in that
 * folder), else a leading number ("3.jpg"). Empty when the name says nothing.
 */
export function slidesOfFile(name: string): number[] {
  const parts = name.split(" / ");
  const file = parts[parts.length - 1];
  const folders = parts.slice(0, -1).reverse();
  const own = namedSlides(file);
  if (own.length) return own;
  for (const f of folders) {
    const n = namedSlides(f);
    if (n.length) return n;
  }
  for (const p of [file, ...folders]) {
    const n = leadingSlide(p);
    if (n) return [Number(n)];
  }
  return [];
}

/** How many of a slide's telling words ("Heart Disorders") a file's name has ("heart-attack.mp4"). */
function cueScore(name: string, cue: string): number {
  const have = keyWords(name.replace(/\.[a-z0-9]{2,5}$/i, ""));
  return keyWords(cue).filter((w) => have.some((h) => sameWord(h, w))).length;
}

/**
 * Which folder file goes with which slide. Each file is used for one slide at most, so no clip is shown twice.
 * 1. Files named after their slide ("Slide 2.mp4", or in a "Slide 2" subfolder).
 * 2. Files named after what the slide shows (`cues`: "Diabetes.mp4" for the slide shown at "Diabetes"), so clips
 *    named by topic are not given out in alphabetical order.
 * 3. Files left in a folder named after several slides ("Slide 1,2,3 / …"), in folder order.
 * 4. Only when nothing matched, no file name carries a number and there are exactly as many clips as slides are
 *    they given out in folder (name) order; `byOrder` then says so.
 */
export function matchFolder(files: File[], slides: number[], cues: Record<number, string> = {}): { picks: Record<number, string>; byOrder: boolean } {
  const media = files.filter((f) => isMedia(f.name)).map((f) => ({ ...f, slides: slidesOfFile(f.name) }));
  const used = new Set<string>();
  const picks: Record<number, string> = {};
  const take = (n: number, id: string) => {
    picks[n] = id;
    used.add(id);
  };
  const ordered = [...slides].sort((a, b) => a - b);
  // A file for this slide alone first.
  for (const n of ordered) {
    const f = media.find((x) => !used.has(x.id) && x.slides.length === 1 && x.slides[0] === n);
    if (f) take(n, f.id);
  }
  // By topic: the best-matching name for each slide, never a file meant for another slide.
  const open = ordered.filter((n) => !picks[n] && cues[n]);
  const pairs = open
    .flatMap((n) => media.filter((f) => !used.has(f.id) && (!f.slides.length || f.slides.includes(n))).map((f) => ({ n, id: f.id, score: cueScore(f.name, cues[n]) })))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.n - b.n);
  for (const p of pairs) if (!picks[p.n] && !used.has(p.id)) take(p.n, p.id);
  // Then the rest of a folder shared by several slides ("Slide 1,2,3"), in folder order.
  for (const n of ordered) {
    const f = picks[n] ? null : media.find((x) => !used.has(x.id) && x.slides.includes(n));
    if (f) take(n, f.id);
  }
  if (Object.keys(picks).length || !slides.length || media.length !== slides.length || media.some((f) => NUMBERED.test(f.name.split(".")[0])))
    return { picks, byOrder: false };
  ordered.forEach((n, i) => (picks[n] = media[i].id));
  return { picks, byOrder: true };
}

/**
 * Drive links in the planning document that point at one clip and are labelled with a slide ("Slide 2", a linked
 * "Slide 2" cell): that clip is the slide's b-roll. Returns them as files (named by their label) and the picks.
 */
export function slideLinks(links: { label: string; url: string }[], slides: number[], fileId: (url: string) => string | null) {
  const files: File[] = [];
  const picks: Record<number, string> = {};
  for (const l of links) {
    const id = fileId(l.url);
    if (!id) continue;
    for (const n of slides) {
      if (picks[n] || !namedFor(l.label, n) || !/slide|s\d|b[\s-]?roll/i.test(l.label)) continue;
      if (Object.values(picks).includes(id)) break;
      picks[n] = id;
      files.push({ id, name: `${l.label} (linked in the planning document)` });
      // One clip, one slide: a link labelled "Slide 1,2,3" is not repeated on every slide it names.
      break;
    }
  }
  return { files, picks };
}
