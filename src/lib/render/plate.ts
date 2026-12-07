import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { brandFile, manifest } from "@/lib/brand/assets";
import type { Speaker } from "@/lib/plan/types";
import { fontFor } from "./fonts";
import { advance, glyphRun, pathData, rasterSvg } from "./text";
import type { Format } from "./timeline";
import type { Layer } from "./film";

/** Geometry of `Lower thrid 1.mov` at its hold, in its own 1920×1080 space (docs/house-style.md). */
export const GEOM = {
  green: "#0CA854",
  hex: { cx: 636.5, cy: 540, polygon: "1,131 74,1 221,1 294,131 221,261 74,261", centre: [147.5, 131], size: [296, 263], border: 13 },
  /** The hand mark inside the hexagon (hexagon.png pixels): it stays upright while the frame turns. */
  mark: { cx: 147.5, cy: 120, r: 82 },
  plate: { left: 405, minRight: 1385, top: 441, bottom: 639, cy: 540, slope: 61 / 99 },
  bar: { left: 775, right: 1274, top: 392, bottom: 482, notch: 27 },
  underline: { x1: 801, x2: 1301, y: 623, h: 4 },
  name: { size: 40, maxWidth: 409 },
  details: { x: 816, size: 27, firstBaseline: 527, pitch: 30, rightPad: 55 },
};

/** Where the samples put the layer: scale and offset of the .mov space in the film. */
export const PLACE: Record<Format, { scale: number; x: number; y: number }> = {
  short: { scale: 0.79, x: -171, y: 976 },
  long: { scale: 1, x: -294, y: 298 },
};

/** [start, end, ease power] in seconds; power 1 is linear, 2–3 an ease-out (fast start, gentle stop). */
type Span = [number, number, number?];
/** [from, to] in seconds before the plate's end. */
type Back = [number, number];
type Timing = {
  in: { grow: Span; spin: Span; settle: Span; open: Span; details: Span; slide: Span; underline: Span; bar: Span; type: Span };
  out: { bar: Back; underline: Back; details: Back; slideBack: Back; close: Back; shrink: Back };
};

/**
 * Real seconds, measured frame by frame (30 fps) from the samples: Shorts 2 from 8.38 s, long from 0.70 s.
 * In: the hexagon grows to 119 % while its frame turns half a turn clockwise (the hand mark stays upright),
 * settles to full size and the plate opens around it; then the details appear as the hexagon slides left, the
 * underline draws from right to left, the name bar grows out of its own centre and the name types on.
 * Out (measured back from the end): the bar shrinks into its centre and fades, the underline pulls back to the
 * left, the details fade while the hexagon glides back to the centre, the plate closes onto it and the hexagon
 * shrinks away (no turn on the way out).
 */
export const TIMING: Record<Format, Timing> = {
  short: {
    in: {
      grow: [0, 0.64, 3], spin: [0, 0.62, 2.5], settle: [0.65, 1.1, 2], open: [1.03, 1.38, 2], details: [1.4, 1.45, 1],
      slide: [1.41, 1.82, 2], underline: [1.39, 1.97, 1], bar: [1.55, 1.94, 1], type: [1.89, 2.67, 1],
    },
    out: { bar: [0.9, 0.52], underline: [0.9, 0.78], details: [0.85, 0.63], slideBack: [0.87, 0.4], close: [0.45, 0.3], shrink: [0.3, 0] },
  },
  long: {
    in: {
      grow: [0.02, 0.88, 3], spin: [0, 0.82, 3], settle: [0.88, 1.4, 2], open: [1.28, 1.9, 2], details: [1.84, 1.89, 1],
      slide: [1.86, 2.45, 3], underline: [1.85, 2.47, 2], bar: [2.07, 2.8, 2], type: [2.45, 3.52, 1],
    },
    out: { bar: [1.22, 0.69], underline: [1.04, 0.87], details: [1.05, 0.76], slideBack: [1.07, 0.42], close: [0.57, 0.4], shrink: [0.37, 0] },
  },
};

/** Seconds from the plate's start until the name has finished typing, and of its closing. */
export const plateIn = (f: Format) => TIMING[f].in.type[1];
export const plateOut = (f: Format) => TIMING[f].out.bar[0];

/** Biggest size of the hexagon as it pops in, and its turn (degrees). */
const POP = 1.19;
const SPIN = 180;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (t: number, [a, b, pow = 1]: Span) => 1 - Math.pow(1 - clamp01((t - a) / (b - a)), pow);
/** Progress of a closing span, `r` seconds before the end. */
const back = (r: number, [a, b]: Back) => clamp01((a - r) / (a - b));
const sine = (x: number) => (1 - Math.cos(Math.PI * x)) / 2;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export type PlateState = {
  hexScale: number;
  /** Turn of the hexagon's frame in degrees (clockwise); the hand mark inside stays upright. */
  hexAngle: number;
  hexCx: number;
  open: number;
  /** Name bar size (it grows from its centre) and opacity. */
  bar: number;
  barAlpha: number;
  /** Drawn part of the underline, as fractions of its length from the left. */
  line: [number, number];
  details: number;
  typed: number;
};

/**
 * State of every part at `t0` seconds into a plate shown for `duration` seconds. `pace` below 1 plays the
 * opening and closing faster (used when the free stretch is short); the complete plate keeps its time.
 */
export function plateState(t0: number, duration: number, format: Format, pace = 1): PlateState {
  const { in: I, out: O } = TIMING[format];
  const t = t0 / pace;
  const r = (duration - t0) / pace;
  let hexScale = t < I.settle[0] ? POP * ease(t, I.grow) : lerp(POP, 1, ease(t, I.settle));
  const hexAngle = SPIN * (ease(t, I.spin) - 1);
  let hexCx = lerp(960, GEOM.hex.cx, ease(t, I.slide));
  let open = ease(t, I.open);
  let bar = ease(t, I.bar);
  let barAlpha = 1;
  let line: [number, number] = [1 - ease(t, I.underline), 1];
  let details = ease(t, I.details);
  const typed = ease(t, I.type);
  if (r <= O.bar[0]) {
    const b = back(r, O.bar);
    // It pales first, then shrinks into its centre.
    bar *= 1 - b * b;
    barAlpha = 1 - b;
    line = [line[0], line[1] * (1 - back(r, O.underline))];
    details *= 1 - back(r, O.details);
    hexCx = lerp(hexCx, 960, sine(back(r, O.slideBack)));
    open *= 1 - sine(back(r, O.close));
    // Quickly at first, then a small dot that lingers.
    hexScale *= Math.pow(1 - back(r, O.shrink), 1.7);
  }
  return { hexScale, hexAngle, hexCx, open, bar, barAlpha, line, details, typed };
}

export type PlateText = { name: string; lines: string[] };

export function plateText(s: Speaker): PlateText {
  return {
    name: (s.name ?? "").toUpperCase(),
    lines: [s.designation, s.regNo ? `Reg. No: ${s.regNo}` : null, s.organisation].filter((x): x is string => !!x?.trim()),
  };
}

const plateRight = (detailsFont: ReturnType<typeof fontFor>["font"], lines: string[]) =>
  Math.max(GEOM.plate.minRight, GEOM.details.x + Math.max(0, ...lines.map((l) => advance(detailsFont, l, GEOM.details.size))) + GEOM.details.rightPad);

const f2 = (v: number) => v.toFixed(2);

/** One frame as SVG content in .mov coordinates. */
function frameSvg(st: PlateState, text: PlateText, right: number, hexHref: string, format: Format): string {
  const G = GEOM;
  const parts: string[] = [];
  if (st.open > 0.005) {
    // The plate opens from the centre of the frame out to its final edges; the details are revealed by it.
    const left = lerp(960 - 140, G.plate.left, st.open);
    const r = lerp(960 + 140, right, st.open);
    const d = (G.plate.cy - G.plate.top) * G.plate.slope;
    const points = `${left},${G.plate.cy} ${left + d},${G.plate.top} ${r - d},${G.plate.top} ${r},${G.plate.cy} ${r - d},${G.plate.bottom} ${left + d},${G.plate.bottom}`;
    const { font } = fontFor(format === "short" ? "shortDetails" : "longDetails");
    const paths = text.lines
      .map((l, i) => pathData(glyphRun(font, l, G.details.x, G.details.firstBaseline + i * G.details.pitch, G.details.size).path))
      .join(" ");
    parts.push(
      `<clipPath id="pc"><polygon points="${points}"/></clipPath>`,
      `<polygon fill="#fff" points="${points}"/>`,
      st.details > 0.005 ? `<path fill="${G.green}" fill-opacity="${st.details.toFixed(3)}" clip-path="url(#pc)" d="${paths}"/>` : "",
    );
  }
  const u = G.underline;
  const [l0, l1] = st.line;
  if (l1 - l0 > 0.002) parts.push(`<rect fill="${G.green}" x="${f2(u.x1 + (u.x2 - u.x1) * l0)}" y="${u.y}" width="${f2((u.x2 - u.x1) * (l1 - l0))}" height="${u.h}"/>`);
  if (st.bar > 0.005 && st.barAlpha > 0.005) {
    const b = G.bar;
    const mid = (b.top + b.bottom) / 2;
    const cx = (b.left + b.right) / 2;
    const { font } = fontFor("plateName");
    let size = G.name.size;
    const full = advance(font, text.name, size);
    if (full > G.name.maxWidth) size *= G.name.maxWidth / full;
    const fullBox = glyphRun(font, text.name, 0, 0, size).path.getBoundingBox();
    const nameX = cx - (fullBox.x1 + fullBox.x2) / 2;
    const capH = (font.charToGlyph("H").getBoundingBox().y2 / font.unitsPerEm) * size;
    const base = mid + capH / 2;
    // Typed letter by letter: the letter being typed fades in.
    const n = text.name.length * st.typed;
    const whole = Math.floor(n);
    const shown = text.name.slice(0, whole);
    const next = text.name[whole];
    const name = shown ? pathData(glyphRun(font, shown, nameX, base, size).path) : "";
    const fading = next && n - whole > 0.02 ? pathData(glyphRun(font, next, nameX + advance(font, shown, size), base, size).path) : "";
    parts.push(
      `<g opacity="${st.barAlpha.toFixed(3)}" transform="translate(${cx} ${mid}) scale(${st.bar.toFixed(4)}) translate(${-cx} ${-mid})">`,
      `<polygon fill="${G.green}" points="${b.left},${mid} ${b.left + b.notch},${b.top} ${b.right - b.notch},${b.top} ${b.right},${mid} ${b.right - b.notch},${b.bottom} ${b.left + b.notch},${b.bottom}"/>`,
      name && `<path fill="#fff" d="${name}"/>`,
      fading && `<path fill="#fff" fill-opacity="${(n - whole).toFixed(3)}" d="${fading}"/>`,
      `</g>`,
    );
  }
  if (st.hexScale > 0.005) {
    const [cx, cy] = G.hex.centre;
    const [w, h] = G.hex.size;
    const m = G.mark;
    // The frame (white with a green border, drawn inside its outline) turns; the hand mark is cut from the
    // artwork in a circle that stays clear of the border at every angle, and stays upright.
    parts.push(
      `<clipPath id="hc"><polygon points="${G.hex.polygon}"/></clipPath>`,
      `<clipPath id="mc"><circle cx="${m.cx}" cy="${m.cy}" r="${m.r}"/></clipPath>`,
      `<g transform="translate(${f2(st.hexCx)} ${G.hex.cy}) scale(${st.hexScale.toFixed(4)}) translate(${-cx} ${-cy})">`,
      `<g transform="rotate(${st.hexAngle.toFixed(2)} ${cx} ${cy})">`,
      `<polygon points="${G.hex.polygon}" fill="#fff" stroke="${G.green}" stroke-width="${G.hex.border * 2}" stroke-linejoin="miter" clip-path="url(#hc)"/>`,
      `</g>`,
      `<image href="${hexHref}" width="${w}" height="${h}" clip-path="url(#mc)"/></g>`,
    );
  }
  return parts.join("");
}

/** Renders the plate as a PNG sequence and returns it as a film layer. */
export async function plateLayer(opts: {
  speaker: Speaker;
  format: Format;
  start: number;
  end: number;
  fps: string;
  dir: string;
  pace?: number;
}): Promise<Layer> {
  const m = await manifest();
  const hexFile = m.plateHexagon?.file;
  if (!hexFile) throw new Error("Name plate artwork missing. Run `npm run brand:import` again.");
  const hexHref = `data:image/png;base64,${(await readFile(brandFile(hexFile))).toString("base64")}`;
  const text = plateText(opts.speaker);
  const right = plateRight(fontFor(opts.format === "short" ? "shortDetails" : "longDetails").font, text.lines);
  const P = PLACE[opts.format];
  const duration = opts.end - opts.start;
  const [num, den = "1"] = opts.fps.split("/");
  const fps = Number(num) / Number(den);
  const frames = Math.ceil(duration * fps);
  // Fixed raster area covering every state (the hexagon at its biggest, turned), in film coordinates.
  const area = { x1: 380 * P.scale + P.x, y1: 340 * P.scale + P.y, x2: (right + 30) * P.scale + P.x, y2: 740 * P.scale + P.y };
  await mkdir(opts.dir, { recursive: true });
  let left = 0, top = 0;
  // While the plate holds still, every frame is the same drawing: draw it once and reuse it.
  const drawn = new Map<string, ReturnType<typeof rasterSvg>>();
  for (let i = 0; i < frames; i++) {
    const st = plateState(i / fps, duration, opts.format, opts.pace ?? 1);
    const content = `<g transform="matrix(${P.scale} 0 0 ${P.scale} ${P.x} ${P.y})">${frameSvg(st, text, right, hexHref, opts.format)}</g>`;
    const r = drawn.get(content) ?? rasterSvg(content, area);
    drawn.set(content, r);
    left = r.left;
    top = r.top;
    await writeFile(path.join(opts.dir, `${String(i).padStart(5, "0")}.png`), r.png);
  }
  return {
    input: ["-framerate", opts.fps, "-i", path.join(opts.dir, "%05d.png")],
    chain: "format=rgba",
    x: String(left),
    y: String(top),
    start: opts.start,
    end: opts.end,
  };
}
