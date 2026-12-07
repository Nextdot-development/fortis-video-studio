import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { joinParts } from "@/lib/media/join";
import { formatOf, probe } from "@/lib/media/probe";
import { makeClip, tempDir } from "../helpers/clips";

describe("probe", () => {
  it("reads size, fps, duration and picks the format by shape", async () => {
    const d = await tempDir();
    const v = await makeClip(path.join(d, "v.mp4"), { width: 180, height: 320, seconds: 1 });
    const p = await probe(v);
    expect([p.width, p.height, p.fps]).toEqual([180, 320, 25]);
    expect(p.duration).toBeCloseTo(1, 1);
    expect(p.audio?.channels).toBe(2);
    expect(formatOf(p)).toBe("short");
    expect(formatOf({ width: 1920, height: 1080 })).toBe("long");
  });
});

describe("joinParts", () => {
  it("joins same-camera parts without re-encoding and deletes the parts", async () => {
    const d = await tempDir();
    const a = await makeClip(path.join(d, "a.mp4"), { seconds: 1 });
    const b = await makeClip(path.join(d, "b.mp4"), { seconds: 2 });
    const fractions: number[] = [];
    const r = await joinParts([a, b], path.join(d, "out.mp4"), (f) => fractions.push(f));
    expect(r.copied).toBe(true);
    expect(r.probe.duration).toBeCloseTo(3, 0);
    expect(existsSync(a) || existsSync(b)).toBe(false);
    expect(fractions.at(-1)).toBe(1);
  });

  it("re-encodes mixed parts to the first part's size and frame rate", async () => {
    const d = await tempDir();
    const a = await makeClip(path.join(d, "a.mp4"), { width: 320, height: 180, fps: 25, seconds: 1 });
    const b = await makeClip(path.join(d, "b.mp4"), { width: 640, height: 360, fps: 30, seconds: 1, audio: false });
    const r = await joinParts([a, b], path.join(d, "out.mp4"));
    expect(r.copied).toBe(false);
    expect([r.probe.width, r.probe.height, r.probe.fps]).toEqual([320, 180, 25]);
    expect(r.probe.audio).not.toBeNull();
    expect(r.probe.duration).toBeCloseTo(2, 0);
  });
});
