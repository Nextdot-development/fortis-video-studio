/**
 * Guards for mistakes found in a delivered long film (Kalyan, 2026-12-04). Each test names the complaint it stops
 * from coming back; see docs/house-style.md ("Colour of overlays" and the Long video section).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOGO_BOX, logoBox } from "@/lib/brand/assets";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { graphicFit } from "@/lib/render/broll-fit";
import { enhanceFrom } from "@/lib/render/enhance";
import { SLIDES, STILL_TO_FILM } from "@/lib/render/film";
import { LONG_SUBTITLE, subtitlePages } from "@/lib/render/layouts";
import { dir } from "@/lib/storage";

const tmp = async (name: string) => path.join(await dir("tmp"), `${crypto.randomUUID()}-${name}`);

/** One pixel of a file, decoded as BT.709 (as players show the film). */
function pixel(file: string, x: number, y: number): number[] {
  const r = spawnSync(FFMPEG, ["-v", "error", "-i", file, "-frames:v", "1", "-vf", `scale=in_color_matrix=bt709:in_range=tv,format=rgb24,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]);
  return [...r.stdout.subarray(0, 3)];
}

describe("overlay colours reach the film as drawn (green was too dark, the film dull)", () => {
  it("a still turned into the BT.709 film keeps its colour", async () => {
    const png = await tmp("green.png");
    const mp4 = await tmp("green.mp4");
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "color=c=0x2A9962:s=64x64:d=1", "-frames:v", "1", png]);
    await ffmpeg(["-v", "error", "-loop", "1", "-i", png, "-t", "0.2", "-vf", `${STILL_TO_FILM},format=yuv420p`, "-c:v", "libx264", "-crf", "10", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", mp4]);
    const [r, g, b] = pixel(mp4, 32, 32);
    expect(Math.abs(r - 0x2a)).toBeLessThanOrEqual(5);
    expect(Math.abs(g - 0x99)).toBeLessThanOrEqual(5);
    expect(Math.abs(b - 0x62)).toBeLessThanOrEqual(5);
  });

  it("every still in the film goes through STILL_TO_FILM", () => {
    const src = readFileSync(path.join(process.cwd(), "src", "lib", "render", "film.ts"), "utf8");
    // Overlay PNGs and logos are read with still(...) and then formatted; a bare format=yuva420p on them is the bug.
    expect(src).not.toMatch(/\[\$\{(hk|k|endLogo)\}:v\]format=yuva420p/);
    expect(src).toMatch(/\$\{l\.chain\},\$\{STILL_TO_FILM\}/);
  });
});

describe("corner logo size (was too big on long films)", () => {
  it("is the channel's size, in the same place for every hospital", async () => {
    expect(LOGO_BOX.long).toMatchObject({ x: 1472, y: 0, w: 448, h: 140 });
    for (const h of ["kalyan", "mulund", "vashi", "raheja"]) {
      const b = await logoBox(h, "long");
      expect([b.x, b.y]).toEqual([1472, 0]);
      expect(await probe(b.file)).toMatchObject({ width: 448, height: 140 });
    }
  });

  it("Kalyan and Mulund keep the corner logo on the end screen in long films too", () => {
    const src = readFileSync(path.join(process.cwd(), "src", "lib", "render", "film.ts"), "utf8");
    expect(src).toMatch(/const endLogo = [^\n]*logoOnEndScreen\(f\.hospital\)/);
  });
});

describe("long-film b-roll transitions stay gentle (were jumpy)", () => {
  it("smears the outgoing shot for about a frame and slides the incoming one only a little", () => {
    expect(SLIDES.long.before).toBeLessThanOrEqual(0.05);
    expect(SLIDES.long.in).toBeLessThanOrEqual(0.15);
    expect(SLIDES.long.out).toBeLessThanOrEqual(0.12);
  });
});

describe("graphic b-roll is never hidden under the subtitles", () => {
  /** A 1920×1080 PNG: plain background, an optional dark block (text) at a height, optional noise (a scene). */
  async function picture(name: string, filter: string) {
    const file = await tmp(name);
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=1920x1080:d=1", "-vf", filter, "-frames:v", "1", file]);
    return file;
  }

  it("moves a chart whose own text sits where the subtitles go", async () => {
    const f = await picture("chart.png", "drawbox=x=500:y=300:w=900:h=400:c=green:t=fill,drawbox=x=600:y=930:w=700:h=70:c=black:t=fill");
    const fit = await graphicFit(f, 1920, 1080, LONG_SUBTITLE.box.y1);
    expect(fit).not.toBeNull();
    expect(fit!.height).toBeLessThan(LONG_SUBTITLE.box.y1);
  });

  it("leaves real scenes and clear graphics full screen", async () => {
    const scene = await picture("scene.png", "noise=alls=100:allf=t,eq=saturation=2");
    expect(await graphicFit(scene, 1920, 1080, LONG_SUBTITLE.box.y1)).toBeNull();
    const clear = await picture("clear.png", "drawbox=x=500:y=200:w=900:h=400:c=green:t=fill");
    expect(await graphicFit(clear, 1920, 1080, LONG_SUBTITLE.box.y1)).toBeNull();
    // A person running off the bottom edge (portrait clip with plain side bars).
    const portrait = await picture("portrait.png", "drawbox=x=760:y=100:w=400:h=980:c=blue:t=fill");
    expect(await graphicFit(portrait, 1920, 1080, LONG_SUBTITLE.box.y1)).toBeNull();
  });
});

describe("subtitles and picture look (one centred box, no lone word, never darkened)", () => {
  it("subtitles sit in one centred box", () => {
    expect(LONG_SUBTITLE.centerX).toBe(960);
  });

  it("no subtitle page of one or two words", () => {
    const text = "These medications are very convenient to use and very effective in treating obesity and preventing diabetes.";
    for (const scale of [1, 1.2, 1.5]) expect(subtitlePages(text, scale).at(-1)!.join(" ").split(" ").length).toBeGreaterThanOrEqual(3);
  });

  it("Enhance never darkens a bright recording", () => {
    expect(enhanceFrom({ yavg: 200, ylow: 120, yhigh: 250, satavg: 10, uavg: 128, vavg: 128 }).exposure).toBe(0);
  });
});

describe.skipIf(!existsSync("storage/validation/long_raw.mp4"))("render speed-up keeps the same picture (Intel graphics)", () => {
  it("frames the doctor exactly as the processor does, at any zoom and position", async () => {
    const { qsvFor, QSV_INPUT } = await import("@/lib/media/hwaccel");
    const { framingChain, framingChainQsv } = await import("@/lib/render/settings");
    const raw = "storage/validation/long_raw.mp4";
    if (!(await qsvFor(raw, await probe(raw)))) return;
    for (const fr of [{ zoom: 1, x: 0.5, y: 0.5 }, { zoom: 1.3, x: 0.3, y: 0.6 }, { zoom: 1.7, x: 0, y: 1 }]) {
      for (const [W, H] of [[1920, 1080], [1080, 1920]]) {
        // No seeking on the chip (it lands on the wrong frame): both read the first frame.
        const r = spawnSync(FFMPEG, ["-hide_banner", "-i", raw, ...QSV_INPUT, "-i", raw, "-filter_complex",
          `[0:v]${framingChain(fr, W, H)},format=yuv420p[a];[1:v]${framingChainQsv(fr, W, H)},format=yuv420p[b];[a][b]psnr`, "-frames:v", "1", "-f", "null", "-"], { encoding: "utf8" });
        const db = Number(/average:([\d.]+)/.exec(r.stderr)?.[1] ?? 0);
        // A wrong crop or a different frame scores ~11–28 dB; the same picture through another scaler 32+.
        expect(db).toBeGreaterThan(30);
      }
    }
  }, 120_000);
});
