import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { testDb } from "@/lib/db";
import { getEdit } from "@/lib/edits";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { startEdit } from "@/lib/prepare";
import { startRender } from "@/lib/render";
import type { Timeline } from "@/lib/render/timeline";
import { dir } from "@/lib/storage";

const W = 1080, H = 1920;

function frameAt(file: string, t: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const c = spawn(FFMPEG, ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const out: Buffer[] = [];
    c.stdout.on("data", (d: Buffer) => out.push(d));
    c.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error("frame grab failed"))));
  });
}
const px = (f: Buffer, x: number, y: number) => [f[(y * W + x) * 3], f[(y * W + x) * 3 + 1], f[(y * W + x) * 3 + 2]];
const meanLuma = (f: Buffer) => {
  let s = 0;
  for (let i = 0; i < f.length; i += 3 * 97) s += 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2];
  return s / (f.length / (3 * 97));
};
const countWhere = (f: Buffer, box: [number, number, number, number], test: (p: number[]) => boolean) => {
  let n = 0;
  for (let y = box[1]; y < box[3]; y += 2) for (let x = box[0]; x < box[2]; x += 2) if (test(px(f, x, y))) n++;
  return n;
};

async function upload(name: string, args: string[]) {
  const id = `${crypto.randomUUID()}.mp4`;
  await ffmpeg([...args, path.join(await dir("uploads"), id)]);
  return { upload: id, name };
}

describe.skipIf(!existsSync("storage/brand/manifest.json"))("end to end: Short from a tiny generated recording", () => {
  let film = "";
  let t: Timeline;

  beforeAll(async () => {
    await testDb();
    // "Speech" 0.5–2.6, 3.2–4.6 (to be cut), 5.1–13.6 over a faint room tone; 14 s, vertical. Long enough for the
    // name plate first and the b-roll after it (b-roll never covers the plate).
    const speech = "between(t,0.5,2.6)+between(t,3.2,4.6)+between(t,5.1,13.6)";
    const rec = await upload("rec.mp4", [
      "-f", "lavfi", "-i", "testsrc2=s=540x960:r=25:d=14",
      "-f", "lavfi", "-i", `aevalsrc='0.35*sin(2*PI*220*t)*(${speech})+0.002*(random(0)-0.5)':s=48000:d=14:c=stereo`,
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
    ]);
    // Optional thumbnail: a blue still image.
    const thumbId = `${crypto.randomUUID()}.png`;
    await ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=1080x1920", "-frames:v", "1", path.join(await dir("uploads"), thumbId)]);
    const thumbnail = { upload: thumbId, name: "thumb.png" };
    const broll = await upload("red.mp4", ["-f", "lavfi", "-i", "color=c=red:s=640x360:r=25:d=4", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]);
    const plan = parsePlan(readText("0:01-0:02\tHello There Doctor\n0:03-0:04\tCut This part\n0:05-0:07\tSecond Point Here\n0:09-0:12\tThird Point Now\tSlide 1\nDr Test Person\nConsultant\nFortis Hospital, Kalyan"));
    // Bold in a planning document: shown in yellow.
    for (const b of plan.blocks) b.keywords = [b.text.split(" ").slice(-2).join(" ")];
    const { edit, done } = await startEdit({
      title: "E2E", hospital: "kalyan", speaker: plan.speaker, plan, planSource: "test",
      recording: [rec], brolls: [{ slide: 1, file: broll }], thumbnail,
    });
    await done;
    const prepared = (await getEdit(edit.id))!;
    expect(prepared.status).toBe("review");
    t = prepared.timeline as Timeline;
    const { done: rendered } = await startRender(edit.id);
    await rendered;
    const finished = (await getEdit(edit.id))!;
    expect(finished.message).toBeNull();
    expect(finished.status).toBe("done");
    film = finished.film_path!;
  }, 600_000);

  it("removes the cut row and appends the end screen", async () => {
    expect(t.segments.length).toBe(2);
    expect(t.duration).toBeLessThan(14 - 1.2);
    const p = await probe(film);
    expect([p.width, p.height]).toEqual([W, H]);
    // Recorded at 25 fps; every film is at least 30 fps.
    expect(p.fps).toBeGreaterThanOrEqual(30);
    expect(p.duration).toBeGreaterThan(t.duration + 4.5);
    const end = await frameAt(film, p.duration - 0.5);
    expect(meanLuma(end)).toBeGreaterThan(200);
    // Kalyan: the corner logo stays on over the end screen.
    expect(countWhere(end, [630, 0, 1080, 122], ([r, g, b]) => g > 120 && r < 90 && b < 120)).toBeGreaterThan(50);
  });

  it("shows the logo box and the bold words in yellow", async () => {
    // The logo shows whenever b-roll does not fill the screen: before the first b-roll.
    const f = await frameAt(film, Math.max(0.5, t.brolls[0].start - 1));
    expect(px(f, 1070, 60).every((c) => c > 230)).toBe(true);
    const green = countWhere(f, [630, 0, 1080, 122], ([r, g, b]) => g > 120 && r < 90 && b < 120);
    expect(green).toBeGreaterThan(50);
    // Text at a moment the name plate is not showing (it sits where the samples put it, over the text band).
    const panel = t.panels.find((x) => !t.plate || x.start >= t.plate.end || x.end <= t.plate.start)!;
    const g = await frameAt(film, Math.min(panel.start + 0.4, (panel.start + panel.end) / 2));
    const yellow = countWhere(g, [150, 1380, 950, 1470], ([r, g, b]) => r > 200 && g > 180 && b < 90);
    expect(yellow).toBeGreaterThan(200);
  });

  it("covers the frame with b-roll, hides the logo, and slides in with motion blur", async () => {
    const b = t.brolls[0];
    expect(b.end - b.start).toBeGreaterThanOrEqual(2 - 0.01);
    const mid = await frameAt(film, (b.start + b.end) / 2);
    const [r, g, bl] = px(mid, 540, 600);
    expect(r).toBeGreaterThan(180);
    expect(g + bl).toBeLessThan(120);
    expect(px(mid, 1070, 60)[1]).toBeLessThan(100);
    // The doctor shot smears sideways in the frames before the b-roll arrives.
    const sharp = (f: Buffer) => {
      let sum = 0;
      for (let y = 600; y < 1300; y += 10) for (let x = 0; x < W - 1; x++) sum += Math.abs(f[(y * W + x + 1) * 3 + 1] - f[(y * W + x) * 3 + 1]);
      return sum;
    };
    const during = sharp(await frameAt(film, b.start - 0.03));
    const before = sharp(await frameAt(film, b.start - 0.6));
    expect(during).toBeLessThan(before * 0.85);
  });

  it("plays the transition whoosh on the b-roll cut", async () => {
    // The test speech is a 220 Hz tone, so anything above 3 kHz at the cut is the whoosh.
    const high = async (from: number) => {
      const log: string = await new Promise((resolve) => {
        const c = spawn(FFMPEG, ["-hide_banner", "-nostats", "-ss", from.toFixed(3), "-t", "0.3", "-i", film, "-af", "highpass=f=3000,highpass=f=3000,volumedetect", "-f", "null", "-"]);
        let out = "";
        c.stderr.on("data", (d: Buffer) => (out += d.toString()));
        c.on("close", () => resolve(out));
      });
      return Number(/mean_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? -91);
    };
    const cut = t.brolls[0].start;
    expect((await high(cut - 0.15)) - (await high(cut - 1.3))).toBeGreaterThan(6);
  });

  it("never lets the sound go above -1 dBFS", async () => {
    const log: string = await new Promise((resolve) => {
      const c = spawn(FFMPEG, ["-hide_banner", "-nostats", "-i", film, "-af", "volumedetect", "-f", "null", "-"]);
      let s = "";
      c.stderr.on("data", (d: Buffer) => (s += d.toString()));
      c.on("close", () => resolve(s));
    });
    const max = Number(/max_volume: (-?[\d.]+) dB/.exec(log)![1]);
    expect(max).toBeLessThanOrEqual(-0.8);
  });

  it("embeds the optional thumbnail as the file's cover picture, after the film's own streams", async () => {
    const { FFPROBE, capture } = await import("@/lib/media/ffmpeg");
    const out = JSON.parse(await capture(FFPROBE, ["-v", "error", "-show_streams", "-of", "json", film])) as {
      streams: { codec_type: string; codec_name: string; width?: number; disposition?: { attached_pic?: number } }[];
    };
    const video = out.streams.filter((x) => x.codec_type === "video");
    expect(video[0]).toMatchObject({ codec_name: "h264", width: W });
    expect(video[0].disposition?.attached_pic).toBe(0);
    expect(video[1]).toMatchObject({ codec_name: "mjpeg" });
    expect(video[1].disposition?.attached_pic).toBe(1);
  });
});
