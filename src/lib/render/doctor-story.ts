import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { brandFile, logoBox } from "@/lib/brand/assets";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { fontFor } from "./fonts";
import { subtitlePages } from "./layouts";
import { advance, glyphRun, pathData, rasterSvg, type Raster } from "./text";
import type { Word } from "@/lib/media/transcribe";
import { cleanWords } from "@/lib/transcript-clean";
import { testimonialCaptions } from "./testimonial";
import { buildTimeline, outsidePlate, toOutput, type Timeline } from "./timeline";

/**
 * Patient testimonial told by the doctor, measured from `public/brand/patient_testimonial_by_doctor.mp4` (Fortis
 * Hospital Mulund, sepsis case, 75 s, 25 fps). Built like a doctor Short (name plate, b-roll, light flashes, end
 * screen), its on-screen text the normal Short's (the user, 2026-12-21), with an optional "Stay tuned for Part 2" card. See docs/house-style.md.
 */
export const DOCTOR_STORY = {
  /** "STAY TUNED FOR / PART 2" (sample 66.16–70.04 s): a hard cut in, then the end screen. */
  part: {
    length: 3.88,
    size: 147,
    /** Baselines of the two lines; the caps' middle is where each line grows from. */
    baselines: [1018, 1197],
    capHeight: 106,
    /** The words come in 0.64 s after the cut and settle over 1.2 s: growing, letters closing up, pale to black. */
    from: 0.64,
    over: 1.2,
    startScale: 0.3,
    startTracking: 18,
    /** Light grey glow with diagonal stripes, read from the sample (brand:import), else drawn. */
    background: "doctor-story/part-background.png",
  },
} as const;

/** The part number its "Stay tuned for Part n" card announces (settings.part), or null for no card. */
export function doctorStoryPart(settings: Record<string, unknown> | null | undefined): number | null {
  const p = settings?.part;
  return typeof p === "number" && Number.isInteger(p) && p >= 2 && p <= 20 ? p : null;
}

/** The card's background: the sample's (brand:import), else a light grey glow with diagonal stripes drawn here. */
function partBackground(): string | Raster {
  const file = brandFile(DOCTOR_STORY.part.background);
  if (existsSync(file)) return file;
  const stripes = [-600, -250, 150, 500, 900, 1300]
    .map((o, i) => `<path d="M${o} -100 L${o + 1500} 2000" stroke="${i % 2 ? "#ffffff" : "#c9c9c9"}" stroke-opacity="${i % 2 ? 0.55 : 0.35}" stroke-width="${i % 3 === 0 ? 90 : 14}"/>`)
    .join("");
  return rasterSvg(
    `<defs><radialGradient id="g" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d4d4d4"/></radialGradient></defs>` +
      `<rect width="1080" height="1920" fill="url(#g)"/>${stripes}`,
    { x1: 2, y1: 2, x2: 1078, y2: 1918 },
  );
}

/** "STAY TUNED FOR / PART n" at one moment (`k` 0 → 1 of its settling), letters drawn one by one. */
function partText(part: number, k: number): string {
  const P = DOCTOR_STORY.part;
  const { font } = fontFor("doctorStoryPart");
  const e = 1 - (1 - k) * (1 - k);
  const scale = P.startScale + (1 - P.startScale) * e;
  const tracking = P.startTracking * (1 - e);
  const size = P.size * scale;
  const opacity = e * e;
  return [`STAY TUNED FOR`, `PART ${part}`]
    .map((line, i) => {
      const chars = Array.from(line);
      const w = chars.reduce((s, ch) => s + advance(font, ch, size), 0) + tracking * (chars.length - 1);
      // Grows from the middle of its capitals.
      const mid = P.baselines[i] - P.capHeight / 2;
      const baseline = mid + (P.capHeight * scale) / 2;
      let x = 540 - w / 2;
      return chars
        .map((ch) => {
          const d = ch.trim() ? pathData(glyphRun(font, ch, x, baseline, size).path) : "";
          x += advance(font, ch, size) + tracking;
          return d ? `<path d="${d}" fill="#000000" fill-opacity="${opacity.toFixed(3)}"/>` : "";
        })
        .join("");
    })
    .join("");
}

/**
 * The "Stay tuned for Part n" card as a clip (`fps`, its length), the hospital's corner logo on it as in the sample.
 * Made once per hospital, part and frame rate.
 */
export async function partCardClip(o: { hospital: string; part: number; fps: string; dir: string }): Promise<{ file: string; length: number }> {
  const P = DOCTOR_STORY.part;
  const rate = (() => {
    const [n, d] = o.fps.split("/").map(Number);
    return d ? n / d : n;
  })();
  const logo = await logoBox(o.hospital, "short");
  // Named after its logo too, so a card made with another logo box is not used again.
  const out = path.join(o.dir, `part-${o.hospital}-${o.part}-${o.fps.replace("/", "_")}-${path.basename(logo.file, ".png")}.mp4`);
  if (existsSync(out)) return { file: out, length: P.length };
  await mkdir(path.join(o.dir, "frames"), { recursive: true });
  const bg = partBackground();
  const bgFile = typeof bg === "string" ? bg : path.join(o.dir, "part-bg.png");
  if (typeof bg !== "string") await writeFile(bgFile, bg.png);
  const frames = Math.round(P.length * rate);
  // The words, frame by frame while they settle; held after.
  for (let n = 0; n < frames; n++) {
    const t = n / rate;
    const k = Math.min(1, Math.max(0, (t - P.from) / P.over));
    const r = rasterSvg(t < P.from ? "" : partText(o.part, k), { x1: 2, y1: 2, x2: 1078, y2: 1918 });
    await writeFile(path.join(o.dir, "frames", `${String(n).padStart(5, "0")}.png`), r.png);
  }
  await ffmpeg([
    "-loop", "1", "-framerate", o.fps, "-i", bgFile,
    "-framerate", o.fps, "-start_number", "0", "-i", path.join(o.dir, "frames", "%05d.png"),
    "-loop", "1", "-framerate", o.fps, "-i", logo.file,
    "-filter_complex",
    `[0:v]scale=1080:1920,format=rgba[bg];[bg][1:v]overlay=0:0:format=auto[t];[t][2:v]overlay=${logo.x}:${logo.y}:format=auto,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
    "-t", P.length.toFixed(3), "-r", o.fps, "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-an", `${out}.part.mp4`,
  ]);
  // Written under another name first, so a clip cut short is never taken for a finished one.
  await rename(`${out}.part.mp4`, out);
  return { file: out, length: P.length };
}

/**
 * Long testimonial told by the doctor, measured from `public/brand/patient_testimonails_long_doctor.mp4` (Hiranandani
 * Hospital Vashi, 1920 × 1080, 2:15). Built like a long video (the hexagon name plate, full-screen b-roll, the
 * hospital's corner logo and long end screen) with the long video's own subtitles and its own title card. See docs/house-style.md.
 */
export const DOCTOR_STORY_LONG = {
  /**
   * Title card (sample 10.6–16.5 s): "A HOLISTIC APPROACH TO PATIENT CARE" in white spaced capitals (Montserrat SemiBold
   * 68, capitals 48 px, 1644 px wide), centred on baseline 576, over the doctor dimmed to 78 %; a Fortis-green bar
   * (#00A650, measured) slants up across the words from (770, 650) to (1150, 415). The logo stays on.
   */
  title: { size: 68, tracking: 5, baseline: 576, color: "#FFFFFF", dim: 0.22, bar: { color: "#00A650", from: [770, 650], to: [1150, 415], width: 24 }, fadeIn: 0.3, maxWidth: 1760 },
} as const;

/** The title card over the doctor: the frame dimmed, the green bar, the spaced capitals (the whole frame, one still; the bar crosses over the words, as in the sample). */
export function storyLongTitleRaster(text: string): Raster {
  const T = DOCTOR_STORY_LONG.title;
  const { font } = fontFor("storyLongTitle");
  const chars = Array.from(text.trim().toUpperCase());
  const widthAt = (size: number, tracking: number) => chars.reduce((s, ch) => s + advance(font, ch, size), 0) + tracking * (chars.length - 1);
  // A long title shrinks to fit (letters and spacing together).
  const k = Math.min(1, T.maxWidth / widthAt(T.size, T.tracking));
  const size = T.size * k, tracking = T.tracking * k;
  let x = 960 - widthAt(size, tracking) / 2;
  const letters = chars
    .map((ch) => {
      const d = ch.trim() ? pathData(glyphRun(font, ch, x, T.baseline, size).path) : "";
      x += advance(font, ch, size) + tracking;
      return d ? `<path fill="${T.color}" d="${d}"/>` : "";
    })
    .join("");
  const B = T.bar;
  const [ax, ay] = B.from, [bx, by] = B.to;
  const len = Math.hypot(bx - ax, by - ay);
  // The bar's two long edges, offset either side of its middle line.
  const nx = ((ay - by) / len) * (B.width / 2), ny = ((bx - ax) / len) * (B.width / 2);
  const bar = `<path fill="${B.color}" d="M${ax + nx} ${ay + ny}L${bx + nx} ${by + ny}L${bx - nx} ${by - ny}L${ax - nx} ${ay - ny}Z"/>`;
  return rasterSvg(`<rect x="0" y="0" width="1920" height="1080" fill="#000000" fill-opacity="${T.dim}"/>${letters}${bar}`, { x1: 2, y1: 2, x2: 1918, y2: 1078 });
}

/**
 * The long testimonial told by the doctor: worked out as a long video (cuts, tidying, the hexagon name plate, b-roll and
 * title cards from the planning document). Subtitles (the long video's own style): the planning document's lines when it has
 * them, else the doctor's own words, sentence by sentence (none while a title card or the name plate is up).
 */
export function storyLongTimeline(input: Parameters<typeof buildTimeline>[0] & { captionWords?: Word[] | null }): Timeline {
  const t = buildTimeline({ ...input, format: "long" });
  if (t.panels.length || !input.words?.length) return { ...t, captionStyle: "story-long" };
  const out = (raw: number) => toOutput(t.segments, raw);
  const hidden = [...t.titleCards, { start: t.duration, end: Infinity }];
  const captions = testimonialCaptions(cleanWords(input.captionWords ?? input.words), t.segments, out, null, hidden, { pages: (text) => subtitlePages(text).map((pg) => pg.join(" ")), redact: false });
  return {
    ...t,
    captions: captions.flatMap((c) => {
      const left = outsidePlate(c, t.plate, 0.8);
      return left ? [{ ...c, ...left }] : [];
    }),
    captionStyle: "story-long",
  };
}
