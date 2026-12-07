import { describe, expect, it } from "vitest";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { DEFAULT_FRAMING, framingChain, type Framing } from "@/lib/render/settings";

// A smooth diagonal gradient (differences grow with the distance moved), framed for a Short at a tenth of the size (108×192), as raw grey pixels.
const frame = (vf: string) =>
  ffmpegOutput(["-f", "lavfi", "-i", "gradients=s=1920x1080:c0=black:c1=white:x0=0:y0=0:x1=1919:y1=1079:speed=0.00001:d=1", "-frames:v", "1", "-vf", `${vf},format=gray`, "-f", "rawvideo", "-"]);
const framed = (f: Partial<Framing>) => frame(framingChain({ ...DEFAULT_FRAMING, ...f }, 108, 192));
const diff = (a: Buffer, b: Buffer) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

describe("doctor framing", () => {
  it("by default fills the frame and crops the centre, as before", async () => {
    const before = await frame("scale=108:192:force_original_aspect_ratio=increase:flags=bicubic,crop=108:192");
    const now = await framed({});
    expect(now.length).toBe(108 * 192);
    // The default may differ by a pixel of rounding (sizes are kept even), far less than any real move.
    expect(diff(before, now)).toBeLessThan(diff(before, await framed({ x: 0.45 })) / 3);
  });

  it("moves the crop across the recording and zooms in", async () => {
    const centre = await framed({});
    expect(diff(await framed({ x: 0 }), centre)).toBeGreaterThan(10);
    expect(diff(await framed({ x: 1 }), centre)).toBeGreaterThan(10);
    // At 1× the picture fills the film top to bottom exactly, so up/down changes nothing; zoomed in, it moves.
    expect(diff(await framed({ y: 0 }), await framed({ y: 1 }))).toBeLessThan(1);
    expect(diff(await framed({ zoom: 2, y: 0 }), await framed({ zoom: 2, y: 1 }))).toBeGreaterThan(10);
  });
});

describe("film frame rate", () => {
  it("is never below 30 fps; faster recordings keep their rate", async () => {
    const { filmFps, rateValue } = await import("@/lib/render/settings");
    expect(filmFps(25)).toBe("30");
    expect(filmFps(24)).toBe("30");
    expect(filmFps(23.976)).toBe("30");
    expect(filmFps(29.97)).toBe("30");
    expect(filmFps(30)).toBe("30");
    expect(filmFps(50)).toBe("50");
    expect(filmFps(59.94)).toBe("60000/1001");
    expect(filmFps(60)).toBe("60");
    expect(filmFps(Number.NaN)).toBe("30");
    for (const f of [24, 25, 29.97, 30, 50, 59.94, 60]) expect(rateValue(filmFps(f))).toBeGreaterThanOrEqual(30);
  });
});
