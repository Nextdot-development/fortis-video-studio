import { describe, expect, it } from "vitest";
import { averageStats, enhanceFrom } from "@/lib/render/enhance";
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
    expect(effectiveColour({ ...measured, enhance: 0 })).toEqual({ temperature: 0, exposure: 0, contrast: 0, saturation: 0 });
    expect(effectiveColour({ ...measured, enhance: 0.5 }).exposure).toBeCloseTo(0.2, 6);
    expect(effectiveColour({ ...measured, enhance: 1.5, exposure: -0.1 }).exposure).toBeCloseTo(0.5, 6);
    expect(effectiveColour({ ...measured, enhance: 9 }).exposure).toBeCloseTo(0.6, 6);
  });
  it("is off in the render at 0 %", () => {
    expect(lutyuv({ ...measured, enhance: 0 })).toBeNull();
    expect(lutyuv({ ...measured, enhance: 1 })).toContain("lutyuv=");
  });
});
