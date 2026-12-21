import type { CaptionPhrase } from "./bgcut";
import type { Layer } from "./film";
import type { MythCard } from "./myth";
import type { Segment, Timeline } from "./timeline";

/**
 * Rendering in pieces, so a change re-makes only what it touches (docs/house-style.md, "Rendering in pieces").
 *
 * 1. The frame grid. The base film is the doctor's kept parts with the cards between them. Each part gets its own whole
 *    number of frames (its length, rounded), and everything laid over the film (text, b-roll, subtitles, captions,
 *    the name plate) is placed on that grid: a time inside a part keeps its distance from the part's start. So a
 *    part's frames depend on nothing before it: cutting a sentence changes its own part, and every part after it
 *    only moves, unchanged.
 * 2. Chunks. The picture is cut into chunks at frames where nothing laid over the film is half way through (a text
 *    panel, a b-roll and its transitions, a subtitle, a caption line, the name plate, a light flash). Each chunk is
 *    made, and kept, on its own; one whose contents did not change is used again as it is.
 */

/** One part of the base film: a kept part of the recording, or a card (Myth vs Fact, BG cut's poster). */
export type Piece =
  | { kind: "seg"; seg: Segment; origin: number; d: number; n: number; g: number }
  | { kind: "card"; card: number; origin: number; d: number; n: number; g: number };

type CardTime = { card: MythCard; start: number; end: number };

/**
 * The base film's parts in order, with the cards before the part they introduce (as the film plays them): `origin`
 * and `d` in the timeline's seconds, `n` frames each and `g` the frame each starts on.
 */
export function planPieces(segments: Segment[], cards: CardTime[], fps: number): Piece[] {
  const out: Piece[] = [];
  let origin = 0;
  let g = 0;
  let spoken = 0;
  let placed = 0;
  const push = (p: { kind: "seg"; seg: Segment; d: number } | { kind: "card"; card: number; d: number }) => {
    const n = Math.max(1, Math.round(p.d * fps));
    out.push({ ...p, origin, n, g } as Piece);
    origin += p.d;
    g += n;
  };
  const card = (j: number) => push({ kind: "card", card: j, d: cards[j].end - cards[j].start });
  for (const seg of segments) {
    while (placed < cards.length && cards[placed].card.at <= spoken + 0.001) card(placed++);
    push({ kind: "seg", seg, d: seg.to - seg.from });
    spoken += seg.to - seg.from;
  }
  while (placed < cards.length) card(placed++);
  return out;
}

export const totalFrames = (pieces: Piece[]) => (pieces.length ? pieces.at(-1)!.g + pieces.at(-1)!.n : 0);

/**
 * A time in the timeline's seconds on the frame grid: the same distance from the start of the part it falls in.
 * `side` "end": a time exactly where two parts meet belongs to the earlier one (an end, not a start).
 */
export function gridTime(pieces: Piece[], fps: number, t: number, side: "start" | "end" = "start"): number {
  for (const p of pieces) {
    const last = p.origin + p.d;
    if (side === "start" ? t < last - 1e-9 : t <= last + 1e-9) {
      const into = Math.min(Math.max(0, t - p.origin), p.n / fps);
      return round((p.g + into * fps) / fps);
    }
  }
  return round(totalFrames(pieces) / fps);
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;

/** The timeline with everything laid over the film moved onto the frame grid (segments stay in raw seconds). */
export function gridTimeline(t: Timeline, pieces: Piece[], fps: number): Timeline {
  const s = (x: number) => gridTime(pieces, fps, x, "start");
  const e = (x: number) => gridTime(pieces, fps, x, "end");
  const span = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: s(x.start), end: Math.max(s(x.start), e(x.end)) });
  return {
    ...t,
    duration: round(totalFrames(pieces) / fps),
    brolls: t.brolls.map(span),
    panels: t.panels.map(span),
    titleCards: t.titleCards.map(span),
    plate: t.plate ? span(t.plate) : null,
    ...(t.captions ? { captions: t.captions.map(span) } : {}),
    ...(t.zooms ? { zooms: t.zooms.map(span) } : {}),
    ...(t.phrases
      ? {
          phrases: t.phrases.map(
            (p): CaptionPhrase => ({
              ...p,
              words: p.words.map((w) => ({ ...w, start: s(w.start), ...(w.end === undefined ? {} : { end: e(w.end) }) })),
              end: e(p.end),
            }),
          ),
        }
      : {}),
  };
}

/** Each card's place on the frame grid (seconds), in the order of the cards. */
export function gridCards(pieces: Piece[], cards: CardTime[], fps: number): CardTime[] {
  return cards.map((c, j) => {
    const p = pieces.find((x) => x.kind === "card" && x.card === j)!;
    return { card: c.card, start: round(p.g / fps), end: round((p.g + p.n) / fps) };
  });
}

/** Extra layers (the name plate, light flashes) moved onto the frame grid. */
export function gridLayers(layers: Layer[], pieces: Piece[], fps: number): Layer[] {
  return layers.map((l) => ({ ...l, start: gridTime(pieces, fps, l.start, "start"), end: Math.max(gridTime(pieces, fps, l.start, "start"), gridTime(pieces, fps, l.end, "end")) }));
}

/** Shortest chunk (seconds): shorter ones cost more in starting FFmpeg than they save. */
export const MIN_CHUNK = 5;

/**
 * Where the picture is cut into chunks (frame numbers, first 0, last the film's length): only at frames where no
 * `spans` (frames [a, b)) is half way through, at the parts' joins and the spans' own edges, the first such frame
 * at least MIN_CHUNK on from the chunk's start. A chunk shorter than half that at the end joins the one before.
 * Cuts are found from the content, so after a change further up the film they fall in the same places again.
 */
export function chunkFrames(pieces: Piece[], spans: { a: number; b: number }[], fps: number, min = MIN_CHUNK): number[] {
  const total = totalFrames(pieces);
  const minFrames = Math.max(1, Math.round(min * fps));
  const free = (x: number) => !spans.some((s) => s.a < x && x < s.b);
  const candidates = [...new Set([...pieces.map((p) => p.g), ...spans.flatMap((s) => [s.a, s.b])])].filter((x) => x > 0 && x < total).sort((a, b) => a - b);
  const cuts = [0];
  for (const x of candidates) if (x - cuts.at(-1)! >= minFrames && free(x)) cuts.push(x);
  if (cuts.length > 1 && total - cuts.at(-1)! < minFrames / 2) cuts.pop();
  cuts.push(total);
  return cuts;
}

/** Frames [a, b) of a span in seconds: from the frame it starts on to the frame after it ends. */
export const spanFrames = (start: number, end: number, fps: number) => ({ a: Math.floor(start * fps + 1e-6), b: Math.ceil(end * fps - 1e-6) });
