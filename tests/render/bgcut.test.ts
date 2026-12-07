import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { makeMatte, MATTE, matteAvailable, releaseMatteModel } from "@/lib/media/matte";
import { parseWhisper } from "@/lib/media/transcribe";
import { probe } from "@/lib/media/probe";
import type { Plan } from "@/lib/plan/types";
import { BGCUT, bgcutLogo, captionPhrases, heroWord, phraseRaster, phraseWidth, stripState } from "@/lib/render/bgcut";
import { bgcutTimeline } from "@/lib/render/bgcut-timeline";
import { renderFilm } from "@/lib/render/film";
import { spliceTimeline } from "@/lib/render/myth-timeline";
import { withDefaults } from "@/lib/render/settings";
import { toOutput, type Timeline } from "@/lib/render/timeline";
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
  it("show one to three words at a time, each from when it is said, never wider than the frame allows", () => {
    expect(phrases.length).toBeGreaterThan(20);
    for (const p of phrases) {
      expect(p.words.length).toBeLessThanOrEqual(3);
      expect(phraseWidth(p.words.map((w) => w.text), p.hero)).toBeLessThanOrEqual(BGCUT.caption.maxWidth + 0.5);
      p.words.forEach((w, i) => i && expect(w.start).toBeGreaterThanOrEqual(p.words[i - 1].start));
      // Punctuation only ever ends a phrase.
      p.words.slice(0, -1).forEach((w) => expect(/[.,?!;:]$/.test(w.text)).toBe(false));
    }
    phrases.forEach((p, i) => i && expect(p.words[0].start).toBeGreaterThanOrEqual(phrases[i - 1].end - 0.001));
    expect(phrases.some((p) => p.words[0].start < 12 && p.end > 12.001)).toBe(false);
  });

  it("keep each word where it will be as more of the phrase appears", () => {
    const one = phraseRaster(["That", "is", "not"], 2, 1);
    const all = phraseRaster(["That", "is", "not"], 2, 3);
    expect([one.left, one.top, one.width, one.height]).toEqual([all.left, all.top, all.width, all.height]);
    expect(one.png.length).toBeLessThan(all.png.length);
  });
});

describe("BG cut name strip", () => {
  it("opens from the middle, holds, and closes back", () => {
    expect(stripState(0, 6)).toEqual({ grow: 0, spread: 0 });
    expect(stripState(BGCUT.strip.open, 6)).toEqual({ grow: 1, spread: 1 });
    expect(stripState(3, 6)).toEqual({ grow: 1, spread: 1 });
    expect(stripState(6, 6).grow).toBe(0);
    // The green ends appear before the bar opens.
    const early = stripState(BGCUT.strip.open * 0.15, 6);
    expect(early.grow).toBeGreaterThan(0);
    expect(early.spread).toBe(0);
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
  it("has captions and a name strip instead of on-screen text and the name plate, and the poster first", () => {
    const t = bgcutTimeline({ plan, pauses, duration: 173.76, words, poster: true, slidesWithMedia: [1] });
    expect(t.panels).toEqual([]);
    expect(t.plate).toBeNull();
    expect(t.strip).not.toBeNull();
    expect(t.phrases!.length).toBeGreaterThan(10);
    expect(t.brolls.map((b) => b.slide)).toEqual([1]);
    expect(t.myth!.cards).toEqual([{ kind: "poster", at: 0, length: BGCUT.poster }]);

    // In the film's time everything comes after the poster.
    const f = spliceTimeline(t);
    expect(f.duration).toBeCloseTo(t.duration + BGCUT.poster, 3);
    expect(f.brolls[0].start).toBeCloseTo(t.brolls[0].start + BGCUT.poster, 3);
    expect(f.strip!.start).toBeCloseTo(t.strip!.start + BGCUT.poster, 3);
    expect(f.phrases![0].words[0].start).toBeCloseTo(t.phrases![0].words[0].start + BGCUT.poster, 3);
  });
  it("starts on the doctor and says so when there is no poster", () => {
    const t = bgcutTimeline({ plan, pauses, duration: 173.76, words, poster: false, slidesWithMedia: [] });
    expect(t.myth).toBeUndefined();
    expect(t.warnings.some((w) => /No thumbnail/.test(w))).toBe(true);
  });
});

describe.skipIf(!brand)("BG cut film", () => {
  it("lays b-roll over the top of the frame, fading into the room, with its own small logo box", { timeout: 300_000 }, async () => {
    const raw = await makeClip(await tmp("raw.mp4"), { width: 540, height: 960, seconds: 6, fps: 30 });
    const red = await tmp("red.png");
    await ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=800x800", "-frames:v", "1", red]);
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
      workDir: work, out, bgcut: { mattes: {}, logo: await bgcutLogo("mulund", work) },
    });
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
    expect(Math.min(...pixel(out, 0.5, BGCUT.logo.x + 4, 4))).toBeGreaterThan(230);
    expect(pixel(out, 3, BGCUT.logo.x + 4, 4)[1]).toBeLessThan(60);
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
    const gray = (x: number, y: number) => [...execFileSync(FFMPEG, ["-v", "error", "-ss", "0.25", "-i", m, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "gray", "-"])][0];
    expect(await probe(m).then((p) => p.width)).toBe(MATTE.w);
    // The doctor sits in the middle of the frame; the top corners are the room.
    expect(gray(270, 600)).toBeGreaterThan(200);
    expect(gray(10, 40)).toBeLessThan(40);
    expect(gray(528, 40)).toBeLessThan(40);
  });
});
