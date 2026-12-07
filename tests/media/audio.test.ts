import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyseAudio, findPauses, safeGain } from "@/lib/media/audio";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { tempDir } from "../helpers/clips";

/** Tone "speech" in the given ranges over a faint noise floor. */
async function speechLike(file: string, ranges: [number, number][], seconds: number, level = 0.3) {
  const on = ranges.map(([a, b]) => `between(t,${a},${b})`).join("+");
  await ffmpeg(["-f", "lavfi", "-i", `aevalsrc='${level}*sin(2*PI*220*t)*(${on})+0.002*(random(0)-0.5)':s=48000:d=${seconds}`, "-c:a", "pcm_s16le", file]);
  return file;
}

describe("analyseAudio", () => {
  it("finds pauses from the recording's own noise floor", async () => {
    const f = await speechLike(path.join(await tempDir(), "a.wav"), [[0.5, 1.5], [2.0, 3.0], [3.6, 4.5]], 5);
    const a = await analyseAudio(f);
    expect(a.floor).toBeLessThan(-45);
    expect(a.speech).toBeGreaterThan(-20);
    const pauses = a.pauses.map((p) => [Math.round(p.start * 10) / 10, Math.round(p.end * 10) / 10]);
    expect(pauses).toEqual([[0, 0.5], [1.5, 2], [3, 3.6], [4.5, 5]]);
    expect(a.peak).toBeGreaterThan(-12);
    expect(a.peak).toBeLessThan(-8);
  });

  it("adapts the threshold to a noisy room", async () => {
    const levels = [...Array(50).fill(-30), ...Array(100).fill(-8), ...Array(30).fill(-31), ...Array(100).fill(-9)];
    const { pauses, floor } = findPauses(levels);
    expect(floor).toBe(-31);
    expect(pauses).toEqual([{ start: 0, end: 0.5 }, { start: 1.5, end: 1.8 }]);
  });

  it("ignores pauses shorter than 120 ms and blips inside a pause", () => {
    const levels = [...Array(50).fill(-10), ...Array(8).fill(-60), ...Array(50).fill(-10), ...Array(20).fill(-60), -10, -10, ...Array(20).fill(-60), ...Array(50).fill(-10)];
    expect(findPauses(levels).pauses).toEqual([{ start: 1.08, end: 1.5 }]);
  });

  it("works out the safe gain from the peak", () => {
    expect(safeGain(-7.3)).toBe(6.3);
    expect(safeGain(-0.5)).toBe(0);
  });
});
