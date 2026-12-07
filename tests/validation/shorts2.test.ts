import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyseAudio } from "@/lib/media/audio";
import { probe } from "@/lib/media/probe";
import { readPlan } from "@/lib/plan";
import { buildTimeline } from "@/lib/render/timeline";

// Real raw recording, downloaded from the link in the planning PDF (not committed).
const RAW = path.join(process.cwd(), "storage", "validation", "shorts2_raw.mp4");

describe.skipIf(!existsSync(RAW))("Shorts 2: real raw recording vs the editor's film", () => {
  it("cuts to about the same length as the sample, with every edge in a pause", async () => {
    const plan = await readPlan({ file: new Uint8Array(await readFile("public/brand/shorts_planning_sample2.pdf")) });
    const info = await probe(RAW);
    const audio = await analyseAudio(RAW);
    const t = buildTimeline({ plan, pauses: audio.pauses, duration: info.duration, format: "short", slidesWithMedia: [1, 2, 3] });
    await mkdir("storage/compare", { recursive: true });
    await writeFile(
      "storage/compare/shorts2-timeline.json",
      JSON.stringify({ info: { duration: info.duration, w: info.width, h: info.height, fps: info.fps }, audio: { ...audio, levels: undefined, pauses: audio.pauses.length }, timeline: t }, null, 1),
    );
    // The editor's film: 58.0 s of speaker before the end screen (they also shortened three long pauses, ≈ 1 s).
    expect(Math.abs(t.duration - 58.0)).toBeLessThan(2.5);
    // Their film starts at raw 4.10 and ends at raw ≈ 63.1.
    expect(Math.abs(t.segments[0].from - 4.1)).toBeLessThan(0.6);
    expect(Math.abs(t.segments.at(-1)!.to - 63.1)).toBeLessThan(0.6);
    for (const p of t.panels) expect(p.end - p.start).toBeGreaterThanOrEqual(0.3);
    expect(t.panels).toHaveLength(12);
    // Their name plate: 8.44–13.04 s.
    expect(Math.abs(t.plate!.start - 8.44)).toBeLessThan(2);
    for (const s of t.segments) {
      const inPause = (x: number) => audio.pauses.some((p) => x >= p.start - 1e-3 && x <= p.end + 1e-3);
      expect(inPause(s.from) || s.from === 0).toBe(true);
      expect(inPause(s.to) || s.to === info.duration).toBe(true);
    }
  }, 300_000);
});
