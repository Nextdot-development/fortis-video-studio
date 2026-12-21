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
import { leakLayers } from "@/lib/render/leak";
import { jumpTimes } from "@/lib/render/transitions";
import { plateLayer } from "@/lib/render/plate";
import { withDefaults } from "@/lib/render/settings";
import { buildTimeline } from "@/lib/render/timeline";

const RAW = path.join(process.cwd(), "storage", "validation", "shorts2_raw.mp4");
const SAMPLE = "public/brand/shorts_sample2.mp4";
const OUT = "storage/compare";

describe.skipIf(!existsSync(RAW) || !existsSync("storage/brand/manifest.json"))("render Shorts 2 from the real raw recording", () => {
  it("makes a film the length of the sample and saves side-by-side frames", async () => {
    await mkdir(OUT, { recursive: true });
    // Films and working files go in a temporary folder, deleted afterwards: only the comparison pictures and notes are
    // kept in storage/compare.
    const scratch = await tempDir();
    onTestFinished(() => rm(scratch, { recursive: true, force: true }));
    // Stand-in b-roll: the editor's own b-roll shots, cut from the sample clear of its transitions
    // (each shot's first 0.25 s is the sample's slide, and earlier frames are the doctor).
    const brolls = [];
    for (const [slide, ss] of [[1, 6.1], [2, 31.45], [3, 42.7]] as const) {
      const file = path.join(OUT, `broll${slide}.mp4`);
      if (!existsSync(file)) await ffmpeg(["-ss", String(ss), "-t", "1.4", "-i", SAMPLE, "-an", "-vf", "crop=iw:ih*0.6:0:0,scale=1080:1920", "-c:v", "libx264", "-preset", "ultrafast", file]);
      brolls.push({ slide, kind: "video" as const, path: file, duration: 1.4 });
    }
    const plan = await readPlan({ file: new Uint8Array(await readFile("public/brand/shorts_planning_sample2.pdf")) });
    const info = await probe(RAW);
    const audio = await analyseAudio(RAW);
    const timeline = buildTimeline({ plan, pauses: audio.pauses, duration: info.duration, format: "short", slidesWithMedia: [1, 2, 3] });
    const out = path.join(scratch, "shorts2-ours.mp4");
    const started = Date.now();
    const fps = fpsOf(info);
    const speaker = plan.speaker;
    const extraLayers = [
      await plateLayer({ speaker, format: "short", start: timeline.plate!.start, end: timeline.plate!.end, fps, dir: path.join(scratch, "work", "plate") }),
      ...(await leakLayers("short", fps, jumpTimes(timeline.segments, [...timeline.brolls, ...timeline.titleCards], timeline.duration))),
    ];
    const { duration } = await renderFilm({
      raw: RAW, probe: info, analysis: audio, timeline, hospital: "kalyan", brolls,
      settings: withDefaults(null), workDir: path.join(scratch, "work"), out, extraLayers,
    });
    await writeFile(path.join(OUT, "shorts2-render.json"), JSON.stringify({ seconds: (Date.now() - started) / 1000, duration, timeline }, null, 1));
    const made = await probe(out);
    expect([made.width, made.height]).toEqual([1080, 1920]);
    expect(Math.abs(made.duration - duration)).toBeLessThan(0.2);

    // Same moments in both films: first text, b-roll, name plate at hold, text, end screen.
    const ours = [0.6, 7.0, timeline.plate!.start + 3.0, 25.5, duration - 1];
    const theirs = [0.6, 6.6, 11.44, 25.5, 62.5];
    const tiles = (file: string, times: number[]) => times.flatMap((t) => ["-ss", String(t), "-i", file]);
    const n = ours.length;
    const scale = [...Array(n * 2).keys()].map((i) => `[${i}:v]scale=270:480,setsar=1[s${i}]`).join(";");
    const row = (from: number) => [...Array(n).keys()].map((i) => `[s${from + i}]`).join("");
    await ffmpeg([
      ...tiles(SAMPLE, theirs), ...tiles(out, ours),
      "-filter_complex", `${scale};${row(0)}hstack=${n}[a];${row(n)}hstack=${n}[b];[a][b]vstack`,
      "-frames:v", "1", path.join(OUT, "shorts2-side-by-side.png"),
    ]);
  }, 1_200_000);
});
