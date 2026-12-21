import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { tempDir } from "../helpers/clips";
import { analyseAudio } from "@/lib/media/audio";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { readPlan } from "@/lib/plan";
import { fpsOf, renderFilm } from "@/lib/render/film";
import { plateLayer } from "@/lib/render/plate";
import { withDefaults } from "@/lib/render/settings";
import { buildTimeline } from "@/lib/render/timeline";

// Real raw recording from the link in the long planning PDF (not committed).
const RAW = path.join(process.cwd(), "storage", "validation", "long_raw.mp4");
const SAMPLE = "public/brand/long_sample1.mp4";
const OUT = "storage/compare";

describe.skipIf(!existsSync(RAW) || !existsSync("storage/brand/manifest.json"))("long video from the real raw recording", () => {
  it("keeps the listed ranges like the editor and renders the long layout", async () => {
    await mkdir(OUT, { recursive: true });
    // Films and working files go in a temporary folder, deleted afterwards: only the comparison pictures and notes are
    // kept in storage/compare.
    const scratch = await tempDir();
    onTestFinished(() => rm(scratch, { recursive: true, force: true }));
    const plan = await readPlan({ file: new Uint8Array(await readFile("public/brand/long_planning_sample.pdf")) });
    const info = await probe(RAW);
    const audio = await analyseAudio(RAW);
    const timeline = buildTimeline({ plan, pauses: audio.pauses, duration: info.duration, format: "long", slidesWithMedia: [] });
    await writeFile(path.join(OUT, "long-timeline.json"), JSON.stringify({ timeline, pauses: audio.pauses, floor: audio.floor, threshold: audio.threshold }, null, 1));
    // The editor kept raw 0.66–88.2, 113.96–141 and 168.1–183.4 (found by aligning their audio with the raw file).
    const near = (a: number, b: number, tol = 1.2) => Math.abs(a - b) <= tol;
    expect(timeline.segments.length).toBe(3);
    expect(near(timeline.segments[0].from, 0.66)).toBe(true);
    expect(near(timeline.segments[1].from, 113.96)).toBe(true);
    // Editor entered at 168.1, in the same 1.3 s silence we enter just before the first word (169.49).
    expect(timeline.segments[2].from).toBeGreaterThanOrEqual(168.1);
    expect(timeline.segments[2].from).toBeLessThanOrEqual(169.49);
    // The planning document says 2:59, but the speaker finishes at 183.4; we must not stop mid-sentence.
    expect(near(timeline.segments[2].to, 183.4, 0.4)).toBe(true);

    const fps = fpsOf(info);
    const out = path.join(scratch, "long-ours.mp4");
    const started = Date.now();
    const { duration } = await renderFilm({
      raw: RAW, probe: info, analysis: audio, timeline, hospital: "raheja", brolls: [],
      settings: withDefaults(null), workDir: path.join(scratch, "work"), out,
      extraLayers: [await plateLayer({ speaker: plan.speaker, format: "long", start: timeline.plate!.start, end: timeline.plate!.end, fps, dir: path.join(scratch, "work", "plate") })],
    });
    await writeFile(path.join(OUT, "long-render.json"), JSON.stringify({ seconds: (Date.now() - started) / 1000, duration, timeline }, null, 1));
    const made = await probe(out);
    expect([made.width, made.height]).toEqual([1920, 1080]);

    // Same moments: name plate held, title card, subtitles, end screen.
    const card = timeline.titleCards[0];
    const sub = timeline.panels.find((p) => p.text.startsWith("PMOS stands for"))!;
    const ours = [timeline.plate!.start + 3.5, (card.start + card.end) / 2, sub.start + 1, duration - 1];
    const theirs = [4.5, 10, 20, 134];
    const n = ours.length;
    const inputs = [...theirs.flatMap((t) => ["-ss", String(t), "-i", SAMPLE]), ...ours.flatMap((t) => ["-ss", String(t), "-i", out])];
    const scale = [...Array(n * 2).keys()].map((i) => `[${i}:v]scale=480:270,setsar=1[s${i}]`).join(";");
    const row = (from: number) => [...Array(n).keys()].map((i) => `[s${from + i}]`).join("");
    await ffmpeg([...inputs, "-filter_complex", `${scale};${row(0)}hstack=${n}[a];${row(n)}hstack=${n}[b];[a][b]vstack`, "-frames:v", "1", path.join(OUT, "long-side-by-side.png")]);
  }, 1_800_000);
});
