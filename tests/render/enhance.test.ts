import { describe, expect, it } from "vitest";
import { averageStats, CHANNEL, channelLook, enhanceFrom, type LookStats } from "@/lib/render/enhance";
import { deepen } from "@/lib/render/settings";

/** What the grade does to a brightness, in the render's own maths (settings.ts lutyuv). */
const graded = (y: number, c: { exposure: number; contrast: number; blacks: number }) => deepen((y * Math.pow(2, c.exposure) - 128) * (1 + c.contrast / 2) + 128, c.blacks);

// Measured (look.ts: faces found by the detector) on raw recordings behind the channel's films, and on the films.
const RAW = {
  long: { frame: { yavg: 186, ylow: 113, yhigh: 236, satavg: 16.8, uavg: 116, vavg: 138 }, skin: { y: 135, sat: 36.3, u: 106.2, v: 157.3 } },
  myth: { frame: { yavg: 169, ylow: 52, yhigh: 222, satavg: 15, uavg: 114, vavg: 138 }, skin: { y: 138.3, sat: 40.6, u: 102.6, v: 160.1 } },
} satisfies Record<string, LookStats>;
const FILMS: Record<string, LookStats> = {
  shorts1: { frame: { yavg: 177, ylow: 33, yhigh: 223, satavg: 11.1, uavg: 129, vavg: 133 }, skin: { y: 115, sat: 23.3, u: 119.4, v: 149.9 } },
  shorts2: { frame: { yavg: 117, ylow: 39, yhigh: 248, satavg: 8.3, uavg: 135, vavg: 124 }, skin: { y: 126.7, sat: 13.6, u: 122.1, v: 137.4 } },
  bgcut: { frame: { yavg: 132, ylow: 48, yhigh: 199, satavg: 21.5, uavg: 120, vavg: 145 }, skin: { y: 113.2, sat: 32.2, u: 110.5, v: 155.4 } },
};

describe("the channel look", () => {
  it("deepens lifted blacks, softens rich skin colour and cools red skin, as the channel's editors did", () => {
    const c = channelLook(RAW.myth);
    expect(c.blacks).toBeGreaterThan(0);
    expect(graded(RAW.myth.frame.ylow, c)).toBeCloseTo(RAW.myth.frame.ylow * CHANNEL.blacks, 0);
    expect(c.saturation).toBeLessThan(0);
    expect(RAW.myth.skin.sat * (1 + c.saturation)).toBeLessThanOrEqual(CHANNEL.skinSat.high);
    expect(c.temperature).toBeLessThan(0);
    // The long video's raw recording: a bright room (its darkest tenth is above skin level), so the tones stay;
    // gentler skin colour; its warmth is already the channel's.
    const l = channelLook(RAW.long);
    expect(l.blacks).toBe(0);
    expect(l.saturation).toBeLessThan(0);
    expect(Math.abs(l.temperature)).toBeLessThan(0.05);
  });

  it("never makes the whites or the face darker", () => {
    for (const look of [...Object.values(RAW), ...Object.values(FILMS)]) {
      const c = channelLook(look);
      expect(graded(look.frame.yhigh, c)).toBeGreaterThanOrEqual(look.frame.yhigh - 1);
      expect(graded(look.skin!.y, c)).toBeGreaterThanOrEqual(look.skin!.y - 1);
    }
  });

  it("leaves the channel's own films nearly as they are", () => {
    for (const [name, look] of Object.entries(FILMS)) {
      const c = channelLook(look);
      expect(Math.abs(c.saturation), name).toBeLessThan(0.05);
      expect(Math.abs(c.temperature), name).toBeLessThan(0.05);
      expect(c.blacks, name).toBe(0);
      expect(c.contrast, name).toBe(0);
    }
  });

  it("works from the picture alone when no face is found", () => {
    expect(channelLook({ frame: RAW.long.frame, skin: null })).toEqual({ ...enhanceFrom({ ...RAW.long.frame }), blacks: 0 });
    // Lifted blacks are still deepened without a face.
    expect(channelLook({ frame: RAW.myth.frame, skin: null }).blacks).toBeGreaterThan(0);
  });

  it("keeps black itself, skin and whites where they are while deepening the shadows", () => {
    expect(deepen(16, 1)).toBe(16);
    expect(deepen(115, 1)).toBe(115);
    expect(deepen(230, 1)).toBe(230);
    expect(deepen(60, 0.8)).toBeLessThan(45);
  });
});
import { DEFAULT_COLOUR, effectiveColour, lutyuv } from "@/lib/render/settings";

// Centre of the frame of the Shorts 2 raw recording at 14, 24, 39 and 54 s (signalstats).
const raw = averageStats([
  { ylow: 46, yavg: 114.2, yhigh: 247, uavg: 137.8, vavg: 122.8, satavg: 16.4 },
  { ylow: 51, yavg: 117.3, yhigh: 247, uavg: 135.5, vavg: 124.6, satavg: 15.9 },
  { ylow: 47, yavg: 115.0, yhigh: 246, uavg: 137.5, vavg: 123.0, satavg: 16.4 },
  { ylow: 48, yavg: 116.9, yhigh: 247, uavg: 136.6, vavg: 123.7, satavg: 16.2 },
]);

describe("Enhance", () => {
  it("on Shorts 2's raw recording does what the Fortis editor did: a little warmer, nothing else", () => {
    const c = enhanceFrom(raw);
    expect(c.exposure).toBe(0);
    expect(c.contrast).toBe(0);
    expect(c.saturation).toBe(0);
    // The editor moved blue-difference by about −2: our temperature shifts it by −12t.
    expect(c.temperature).toBeGreaterThan(0.08);
    expect(c.temperature).toBeLessThan(0.2);
  });

  it("brightens dark footage, adds contrast to flat footage and colour to washed-out footage, gently", () => {
    const c = enhanceFrom({ yavg: 70, ylow: 60, yhigh: 140, satavg: 6, uavg: 128, vavg: 128 });
    expect(c.exposure).toBeGreaterThan(0.2);
    expect(c.exposure).toBeLessThanOrEqual(0.5);
    expect(c.contrast).toBeGreaterThan(0);
    expect(c.contrast).toBeLessThanOrEqual(0.4);
    expect(c.saturation).toBeGreaterThan(0);
    expect(c.saturation).toBeLessThanOrEqual(0.3);
    expect(c.temperature).toBe(0);
  });

  it("leaves well-shot footage alone", () => {
    expect(enhanceFrom({ yavg: 120, ylow: 30, yhigh: 230, satavg: 20, uavg: 128, vavg: 129 })).toEqual({ exposure: 0, contrast: 0, saturation: 0, temperature: 0 });
  });

  it("never darkens a bright shot (white coat, white wall), even one with clipped whites", () => {
    expect(enhanceFrom({ yavg: 150, ylow: 60, yhigh: 240, satavg: 14, uavg: 128, vavg: 128 }).exposure).toBe(0);
    // The Kalyan recording (white wall at 247): darkening it turned the wall grey and the film dull.
    expect(enhanceFrom({ yavg: 190, ylow: 70, yhigh: 247, satavg: 10.3, uavg: 128, vavg: 128 }).exposure).toBe(0);
  });
});

describe("Enhance strength", () => {
  const measured = { ...DEFAULT_COLOUR, autoExposure: 0.4, autoTemperature: 0.1 };
  it("scales the measured correction and adds it to the editor's sliders", () => {
    expect(effectiveColour({ ...measured, enhance: 0 })).toEqual({ temperature: 0, exposure: 0, contrast: 0, saturation: 0, blacks: 0 });
    expect(effectiveColour({ ...measured, enhance: 0.5 }).exposure).toBeCloseTo(0.2, 6);
    expect(effectiveColour({ ...measured, enhance: 1.5, exposure: -0.1 }).exposure).toBeCloseTo(0.5, 6);
    expect(effectiveColour({ ...measured, enhance: 9 }).exposure).toBeCloseTo(0.6, 6);
  });
  it("is off in the render at 0 %", () => {
    expect(lutyuv({ ...measured, enhance: 0 })).toBeNull();
    expect(lutyuv({ ...measured, enhance: 1 })).toContain("lutyuv=");
  });
});
