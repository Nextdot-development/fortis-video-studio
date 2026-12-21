import { LOGO_BOX } from "@/lib/brand/assets";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { makeMatte, MATTE, matteAvailable, releaseMatteModel } from "@/lib/media/matte";
import { blackBorders } from "@/lib/media/borders";
import { parseWhisper } from "@/lib/media/transcribe";
import { probe } from "@/lib/media/probe";
import type { Plan } from "@/lib/plan/types";
import { BGCUT, captionPhrases, heroWord, phraseLayout, phraseRaster, phraseStates, phraseWidth, READABLE } from "@/lib/render/bgcut";
import { bgcutTimeline } from "@/lib/render/bgcut-timeline";
import { renderFilm } from "@/lib/render/film";
import { spliceTimeline } from "@/lib/render/myth-timeline";
import { withDefaults } from "@/lib/render/settings";
import { toOutput, toRaw, type Timeline } from "@/lib/render/timeline";
import { dir } from "@/lib/storage";
import { makeClip } from "../helpers/clips";

const words = parseWhisper(JSON.parse(readFileSync("tests/fixtures/whisper-myth-raw.json", "utf8")));
const tmp = async (name: string) => path.join(await dir("tmp"), `${crypto.randomUUID()}-${name}`);
const brand = existsSync("storage/brand/manifest.json");

function pixel(file: string, t: number, x: number, y: number): number[] {
  const out = execFileSync(FFMPEG, ["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  return [...out.subarray(0, 3)];
}

describe("BG cut captions", () => {
  it("make the phrase's key word large: a 'not' first, else its longest meaningful word", () => {
    expect(heroWord(["That", "is", "not", "true."])).toBe(2);
    expect(heroWord(["Cancer", "causes", "pain."])).toBe(0);
    expect(heroWord(["it's", "true."])).toBe(1);
    expect(heroWord(["your", "lifestyle", "does"])).toBe(1);
  });

  const segs = [{ from: 29.9, to: 61.2 }];
  const phrases = captionPhrases(words, segs, (raw) => toOutput(segs, raw), [12]);
  it("show one to four words at a time, each from when it is said, never wider than the frame allows", () => {
    expect(phrases.length).toBeGreaterThan(15);
    for (const p of phrases) {
      expect(p.words.length).toBeLessThanOrEqual(READABLE.maxWords);
      expect(phraseWidth(p.words.map((w) => w.text), p.hero)).toBeLessThanOrEqual(BGCUT.caption.maxWidth + 0.5);
      p.words.forEach((w, i) => i && expect(w.start).toBeGreaterThanOrEqual(p.words[i - 1].start));
      // A full stop only ever ends a phrase (a comma may sit inside one, as in the sample's "So, let me").
      p.words.slice(0, -1).forEach((w) => expect(/[.?!]$/.test(w.text)).toBe(false));
    }
    phrases.forEach((p, i) => i && expect(p.words[0].start).toBeGreaterThanOrEqual(phrases[i - 1].end - 0.001));
    expect(phrases.some((p) => p.words[0].start < 12 && p.end > 12.001)).toBe(false);
  });

  it("bring every word in as it is said: a frame early, the key word two, never late", () => {
    const said = words.filter((w) => (w.start + w.end) / 2 >= 29.9 && (w.start + w.end) / 2 <= 61.2).map((w) => toOutput(segs, w.start));
    const shownAt = phrases.flatMap((p) => p.words.map((w) => w.start));
    expect(shownAt).toHaveLength(said.length);
    shownAt.forEach((t, i) => {
      expect(t).toBeLessThanOrEqual(said[i] + 0.001);
      expect(said[i] - t).toBeLessThanOrEqual(BGCUT.caption.sync.heroLead + 0.001);
    });
    // Fast speech still reads: most phrases are up 0.8 s or more (short ones are joined, up to four words).
    const shown = phrases.slice(0, -1).map((p, i) => phrases[i + 1].words[0].start - p.words[0].start);
    expect(shown.filter((s) => s < READABLE.minShow - 0.01).length / shown.length).toBeLessThan(0.35);
  });

  it("clear the line in a pause, just after the last word", () => {
    const segs1 = [{ from: 0, to: 10 }];
    const w = (text: string, start: number, end: number) => ({ text, start, end });
    const [first, second] = captionPhrases([w("come", 1, 1.2), w("to", 1.2, 1.4), w("us", 1.4, 1.6), w("early.", 1.8, 2.1), w("So,", 3.4, 3.6), w("let", 3.6, 3.8)], segs1, (x) => x);
    expect(first.end).toBeCloseTo(2.1 + BGCUT.caption.sync.tail, 3);
    expect(second.words[0].start).toBeCloseTo(3.4 - BGCUT.caption.sync.lead, 3);
  });

  it("add each word whole as it is said; the key word has one small faint frame; the line goes at once", () => {
    const frame = 1 / 25;
    const p = { words: [{ text: "come", start: 15.4 }, { text: "to", start: 15.6 }, { text: "us", start: 15.8 }, { text: "early.", start: 16.4 }], hero: 3, end: 17 };
    const at = (t: number) => phraseStates(p, frame).find((s) => s.start <= t + 1e-6 && t < s.end - 1e-6)!;
    expect(at(15.5)).toEqual({ start: 15.4, end: 15.6, shown: 1, pop: false, alpha: [1] });
    expect(at(15.7).shown).toBe(2);
    expect(at(16.1)).toMatchObject({ shown: 3, pop: false });
    // One pop frame, then whole to the end: this line starts with small words, so nothing fades.
    expect(at(16.4)).toMatchObject({ shown: 4, pop: true, end: 16.44 });
    expect(at(16.6)).toMatchObject({ shown: 4, pop: false, alpha: [1, 1, 1, 1], end: 17 });
    const all = phraseStates(p, frame);
    all.forEach((s, i) => i && expect(s.start).toBeCloseTo(all[i - 1].end, 6));
    expect(all.at(-1)!.end).toBe(17);
    // At 30 fps too the pop is one frame only (a frame end rounded to the millisecond once kept it up to the next word).
    const p30 = { words: [{ text: "your", start: 5.9 }, { text: "lifestyle", start: 5.98 }, { text: "does", start: 6.65 }], hero: 1, end: 6.9 };
    const pops = phraseStates(p30, 1 / 30).filter((s) => s.pop);
    expect(pops).toHaveLength(1);
    expect(pops[0].end - pops[0].start).toBeCloseTo(1 / 30, 2);
  });

  it("fade said small words to ghosts in a line that starts with its key word; never the key word or the last word", () => {
    const frame = 1 / 25;
    const D = BGCUT.caption.dim;
    const p = {
      words: [{ text: "Anything", start: 4.99, end: 5.3 }, { text: "that", start: 5.36, end: 5.45 }, { text: "affects", start: 5.6, end: 5.9 }],
      hero: 0,
      end: 6.0,
    };
    const at = (t: number) => phraseStates(p, frame).find((s) => s.start <= t + 1e-6 && t < s.end - 1e-6)!;
    expect(at(5.0).pop).toBe(true);
    // "that" fades from just after it is said, over four frames, to a ghost that stays.
    const fading = phraseStates(p, frame).map((s) => s.alpha[1]).filter((a) => a !== undefined && a < 1 && a > D.to);
    expect(fading.length).toBe(3);
    expect(at(5.98).alpha).toEqual([1, D.to, 1]);
    // The yellow key word never fades.
    expect(phraseStates(p, frame).every((s) => s.alpha[0] === 1)).toBe(true);
    // A line starting with a small word keeps its words whole.
    const whole = { words: [{ text: "That", start: 8.3, end: 8.5 }, { text: "not", start: 8.6, end: 8.9 }], hero: 1, end: 9.3 };
    expect(phraseStates(whole, frame).every((s) => s.alpha.every((a) => a === 1))).toBe(true);
  });

  it("re-centre the line as each word arrives, with only the key word large", () => {
    const words = ["That", "is", "not", "true."];
    for (let k = 1; k <= words.length; k++) {
      const line = phraseLayout(words, 2, k);
      const mid = (line[0].x + line.at(-1)!.x + line.at(-1)!.width) / 2;
      expect(mid).toBeCloseTo(540, 0);
      expect(line.map((w) => w.big)).toEqual(words.slice(0, k).map((_, i) => i === 2));
    }
    // On its pop frame the key word is drawn small and faint; the picture covers the same area.
    const popping = phraseRaster(words, 2, 3, { pop: true });
    const settled = phraseRaster(words, 2, 3);
    expect([popping.left, popping.top]).toEqual([settled.left, settled.top]);
    expect(popping.png.length).toBeLessThan(settled.png.length);
  });
});

describe("BG cut timeline", () => {
  const slide = (number: number, from: number, to: number) => ({ number, from, to, label: null, popup: false });
  const plan: Plan = {
    title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
    start: { time: 29.9, cue: null }, end: { time: 61.2, cue: null }, cuts: [],
    blocks: [{ from: 30, to: 34.5, text: "Heading", keywords: [], bullets: [], slides: [slide(1, 30.5, 34)], titleCard: null, intro: false }],
    mode: "table", links: [], problems: [], warnings: [],
  };
  const pauses = [] as { start: number; end: number }[];
  it("has captions instead of on-screen text, the Shorts name plate, and the poster first", () => {
    const t = bgcutTimeline({ plan, pauses, duration: 173.76, words, poster: true, slidesWithMedia: [1] });
    expect(t.panels).toEqual([]);
    expect(t.plate).not.toBeNull();
    expect(t.phrases!.length).toBeGreaterThan(10);
    expect(t.brolls.map((b) => b.slide)).toEqual([1]);
    expect(t.myth!.cards).toEqual([{ kind: "poster", at: 0, length: BGCUT.poster }]);

    // In the film's time everything comes after the poster.
    const f = spliceTimeline(t);
    expect(f.duration).toBeCloseTo(t.duration + BGCUT.poster, 3);
    expect(f.brolls[0].start).toBeCloseTo(t.brolls[0].start + BGCUT.poster, 3);
    expect(f.plate!.start).toBeCloseTo(t.plate!.start + BGCUT.poster, 3);
    expect(f.phrases![0].words[0].start).toBeCloseTo(t.phrases![0].words[0].start + BGCUT.poster, 3);
  });
  it("shows no caption while the name plate is up, also when the plate is placed by hand", () => {
    for (const plateAt of [null, { from: 30, to: 37 }, { from: 61.3, to: 67.1 }]) {
      const t = bgcutTimeline({ plan, pauses, duration: 173.76, words, poster: true, slidesWithMedia: [], plateAt });
      for (const x of [t, spliceTimeline(t)]) {
        expect(x.phrases!.length).toBeGreaterThan(10);
        for (const p of x.phrases!) expect(p.end <= x.plate!.start || p.words[0].start >= x.plate!.end).toBe(true);
      }
    }
  });
  it("without a planning document: b-roll added by hand plays at its own times; corrected captions are used", () => {
    const none: Plan = {
      title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
      start: null, end: null, cuts: [], blocks: [], mode: "table", links: [], problems: [], warnings: [],
    };
    const t = bgcutTimeline({ plan: none, pauses, duration: 173.76, words, poster: false, slidesWithMedia: [1, 2], brollAt: { 1: { from: 20, to: 24 }, 2: { from: 40, to: 43 } } });
    expect(t.brolls.map((b) => [b.slide, Math.round(toRaw(t.segments, b.start)), Math.round(toRaw(t.segments, b.end))])).toEqual([
      [1, 20, 24],
      [2, 40, 43],
    ]);
    // The captions follow the corrected words; the tidying still goes by what was said.
    const corrected = words.map((w, i) => (i === 100 ? { ...w, text: "Corrected" } : w));
    const c = bgcutTimeline({ plan: none, pauses, duration: 173.76, words, captionWords: corrected, poster: false, slidesWithMedia: [] });
    expect(c.phrases!.flatMap((p) => p.words.map((w) => w.text))).toContain("Corrected");
    expect(c.segments).toEqual(bgcutTimeline({ plan: none, pauses, duration: 173.76, words, poster: false, slidesWithMedia: [] }).segments);
  });
  it("starts on the doctor and says so when there is no poster", () => {
    const t = bgcutTimeline({ plan, pauses, duration: 173.76, words, poster: false, slidesWithMedia: [] });
    expect(t.myth).toBeUndefined();
    expect(t.warnings.some((w) => /No thumbnail/.test(w))).toBe(true);
  });
});

describe.skipIf(!brand)("BG cut film", () => {
  it("lays b-roll over the top of the frame, fading into the room, with the Shorts logo box", { timeout: 300_000 }, async () => {
    const raw = await makeClip(await tmp("raw.mp4"), { width: 540, height: 960, seconds: 6, fps: 30 });
    const red = await tmp("red.png");
    // A picture exported with black bars at both sides (the gaps the editors saw): only the red part may show.
    await ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=500x800", "-frames:v", "1", "-vf", "pad=800:800:150:0:white", red]);
    const timeline: Timeline = {
      format: "short", duration: 6, segments: [{ from: 0, to: 6 }], panels: [], titleCards: [], plate: null, warnings: [],
      brolls: [{ slide: 1, start: 1, end: 5 }],
      phrases: [{ words: [{ text: "That", start: 0.2 }, { text: "is", start: 0.4 }, { text: "not", start: 0.6 }], hero: 2, end: 0.9 }],
    };
    const info = await probe(raw);
    const work = await tmp("work");
    const out = await tmp("film.mp4");
    await renderFilm({
      raw, probe: info, analysis: { floor: -60, loudness: -20 }, timeline, hospital: "mulund",
      brolls: [{ slide: 1, kind: "photo", path: red, duration: null, width: 800, height: 800 }],
      settings: withDefaults({ sound: { music: "none", transitionSound: false, denoise: false } } as never),
      workDir: work, out, bgcut: { mattes: {} },
    });
    // Edge to edge: no black at either side of the top.
    for (const x of [4, 1074]) expect(pixel(out, 3, x, 300)[0]).toBeGreaterThan(200);
    const top = pixel(out, 3, 300, 300);
    expect(top[0]).toBeGreaterThan(200);
    expect(top[1]).toBeLessThan(60);
    // Half way down the fade the room shows through; below it only the room.
    const fade = pixel(out, 3, 300, Math.round((BGCUT.broll.solid + BGCUT.broll.bottom) / 2));
    const room = pixel(out, 3, 300, 1500);
    const before = pixel(out, 0.5, 300, Math.round((BGCUT.broll.solid + BGCUT.broll.bottom) / 2));
    expect(fade[0]).toBeGreaterThan(before[0] - 5);
    expect(Math.abs(room[0] - pixel(out, 0.5, 300, 1500)[0])).toBeLessThan(25);
    // The logo box is white at the top right while the doctor is on screen, and gone under the b-roll.
    expect(Math.min(...pixel(out, 0.5, LOGO_BOX.short.x + 4, 4))).toBeGreaterThan(230);
    expect(pixel(out, 3, LOGO_BOX.short.x + 4, 4)[1]).toBeLessThan(60);
  });
});

describe("b-roll borders", () => {
  const padded = async (colour: string, video = false) => {
    const file = await tmp(video ? "padded.mp4" : "padded.png");
    const src = `testsrc2=s=500x800${video ? ":d=2" : ""}`;
    await ffmpeg(["-f", "lavfi", "-i", src, ...(video ? [] : ["-frames:v", "1"]), "-vf", `pad=800:800:150:0:${colour}`, ...(video ? ["-pix_fmt", "yuv420p"] : []), file]);
    return file;
  };
  it("finds black, white and light grey bars around the picture, in photos and clips", async () => {
    for (const colour of ["black", "white", "0xE6E6E6"]) expect(await blackBorders(await padded(colour), null), colour).toEqual({ w: 500, h: 800, x: 150, y: 0 });
    const clip = await blackBorders(await padded("white", true), 2);
    expect(clip).toMatchObject({ w: 500, x: 150 });
  });
  it("finds a portrait picture inside a landscape clip (a third of its width, on white)", async () => {
    const file = await tmp("portrait.mp4");
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=348x540:d=2", "-vf", "pad=960:540:306:0:white", "-pix_fmt", "yuv420p", file]);
    expect(await blackBorders(file, 2)).toMatchObject({ w: 348, h: 540, x: 306, y: 0 });
  });
  it("leaves a picture with no border alone", async () => {
    const plain = await tmp("plain.png");
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=800x800", "-frames:v", "1", plain]);
    expect(await blackBorders(plain, null)).toBeNull();
  });
});

describe.skipIf(!brand)("a film with hundreds of caption pictures", () => {
  it("renders (each picture once made the command longer than Windows allows: spawn ENAMETOOLONG)", { timeout: 300_000 }, async () => {
    const raw = await makeClip(await tmp("raw.mp4"), { width: 540, height: 960, seconds: 20, fps: 30 });
    // 70 phrases of three words (≈ 300 caption pictures with the pop-ins): more than a 3-minute BG cut's worth per 20 s.
    const phrases = Array.from({ length: 70 }, (_, i) => {
      const s = i * 0.28;
      return { words: [{ text: "That", start: s }, { text: "is", start: s + 0.08 }, { text: "not", start: s + 0.16 }], hero: 2, end: s + 0.27 };
    });
    const timeline: Timeline = { format: "short", duration: 20, segments: [{ from: 0, to: 20 }], panels: [], titleCards: [], plate: null, warnings: [], brolls: [], phrases };
    const work = await tmp("work");
    const out = await tmp("film.mp4");
    await renderFilm({
      raw, probe: await probe(raw), analysis: { floor: -60, loudness: -20 }, timeline, hospital: "mulund", brolls: [],
      settings: withDefaults({ sound: { music: "none", transitionSound: false, denoise: false } } as never),
      workDir: work, out, bgcut: { mattes: {} },
    });
    expect((await probe(out)).duration).toBeGreaterThan(20);
    // The captions are on screen: the key word's yellow at the caption line (a still that never showed was the
    // other way this went wrong).
    const row = execFileSync(FFMPEG, ["-v", "error", "-ss", "10.2", "-i", out, "-frames:v", "1", "-vf", `crop=1080:120:0:${BGCUT.caption.baseline - 100}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    let yellow = 0;
    for (let i = 0; i < row.length; i += 3) if (row[i] > 200 && row[i + 1] > 190 && row[i + 2] < 140) yellow++;
    expect(yellow).toBeGreaterThan(300);
  });
});

describe.skipIf(!matteAvailable() || !existsSync("public/brand/shorts_sample1.mp4"))("cutting the doctor out", () => {
  afterAll(releaseMatteModel);
  it("finds the doctor and not the room, on a real Shorts frame", { timeout: 120_000 }, async () => {
    const m = await makeMatte({
      key: `test-${crypto.randomUUID()}`,
      input: ["-ss", "20", "-t", "1", "-i", "public/brand/shorts_sample1.mp4"],
      chain: `[0:v]scale=${MATTE.w}:${MATTE.h},fps=30,format=rgb24[m]`,
      frames: 10,
      fps: "30",
    });
    const gray = (x: number, y: number) => [...execFileSync(FFMPEG, ["-v", "error", "-ss", "0.25", "-i", m.alpha, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "gray", "-"])][0];
    expect(await probe(m.alpha).then((p) => p.width)).toBe(MATTE.w);
    // The doctor sits in the middle of the frame; the top corners are the room.
    expect(gray(540, 900)).toBeGreaterThan(200);
    expect(gray(10, 40)).toBeLessThan(40);
    expect(gray(1060, 40)).toBeLessThan(40);
  });
});

describe.skipIf(!existsSync("storage/brand/manifest.json"))("the cut-out stays with the doctor", () => {
  it("every frame has its own mask, not the one before", { timeout: 300_000 }, async () => {
    const d = await dir("tmp");
    const make = (name: string, args: string[]) => {
      const f = path.join(d, name);
      execFileSync(FFMPEG, ["-v", "error", "-y", ...args, f]);
      return f;
    };
    // A red bar moving 12 px a frame on a white wall, its exact mask, over a black b-roll: any frame out of step shows white.
    const bar = (bg: string, fg: string) => `color=c=${bg}:s=1080x1920:r=30:d=2[b];color=c=${fg}:s=200x1920:r=30:d=2[f];[b][f]overlay=x='100+12*n':y=0:shortest=1`;
    const raw = make("bar.mp4", ["-f", "lavfi", "-i", bar("white", "red"), "-f", "lavfi", "-i", "sine=440:d=2", "-c:v", "libx264", "-crf", "8", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
    const alpha = make("bar.mkv", ["-f", "lavfi", "-i", `${bar("black", "white")},format=gray`, "-c:v", "ffv1"]);
    const clip = make("black.mp4", ["-f", "lavfi", "-i", "color=c=black:s=1080x1060:r=30:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p"]);
    const timeline = { format: "short", duration: 2, segments: [{ from: 0, to: 2 }], panels: [], brolls: [{ slide: 1, start: 0, end: 2 }], titleCards: [], plate: null, warnings: [], phrases: [], zooms: [] };
    const out = path.join(d, "step.mp4");
    await renderFilm({
      raw, probe: await probe(raw), analysis: { floor: -60, loudness: -20 }, timeline: timeline as never, hospital: "mulund",
      brolls: [{ slide: 1, kind: "video", path: clip, duration: 2, width: 1080, height: 1060 }],
      settings: withDefaults({ sound: { music: "none", denoise: false } } as never), workDir: path.join(d, "step"), out, bgcut: { mattes: { 1: { alpha, fg: raw } } },
    });
    const rows = execFileSync(FFMPEG, ["-v", "error", "-ss", "0.4", "-t", "1", "-i", out, "-vf", "crop=1080:2:0:300,format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
    let white = 0;
    for (let i = 0; i < rows.length; i += 3) if (rows[i + 1] > 150) white++;
    expect(white).toBe(0);
  });
});
