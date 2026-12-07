import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { plateLayer, plateState, plateText } from "@/lib/render/plate";
import { tempDir } from "../helpers/clips";

describe("name plate animation", () => {
  it("pops in, opens, holds and closes in the measured order", () => {
    const s = (t: number) => plateState(t, 4.6, "short");
    expect(s(0).hexScale).toBe(0);
    expect(s(0.7).hexScale).toBeGreaterThan(1);
    // The frame turns half a turn as it pops in, and is square again once it has settled.
    expect(s(0.1).hexAngle).toBeLessThan(-90);
    expect(s(1.0).hexAngle).toBe(0);
    expect(s(0.7).open).toBe(0);
    // Sample at 1.4 s: plate fully open, hexagon still centred.
    expect(s(1.4).open).toBe(1);
    expect(s(1.4).hexCx).toBe(960);
    // The underline draws from its right end; the bar grows out of its centre.
    expect(s(1.6).line[1]).toBe(1);
    expect(s(1.6).line[0]).toBeGreaterThan(0.5);
    expect(s(1.7).bar).toBeGreaterThan(0.2);
    expect(s(1.7).bar).toBeLessThan(0.6);
    expect(s(2.7)).toMatchObject({ open: 1, bar: 1, typed: 1, details: 1, line: [0, 1] });
    expect(s(2.7).hexCx).toBeCloseTo(636.5, 1);
    // 0.4 s before the end: bar gone, underline pulled back, hexagon back in the centre, plate closing.
    expect(s(4.2).bar).toBe(0);
    expect(s(4.2).line[1]).toBe(0);
    expect(s(4.2).hexCx).toBeCloseTo(960, 0);
    expect(s(4.2).open).toBeGreaterThan(0.6);
    expect(s(4.2).hexAngle).toBe(0);
    expect(s(4.6).hexScale).toBeLessThan(0.01);
    expect(s(4.6).open).toBe(0);
  });

  it.each(["short", "long"] as const)("shows every detail fully for the full-view time (%s)", async (format) => {
    const { PLATE, PLATE_FULL_VIEW } = await import("@/lib/render/timeline");
    const d = PLATE[format];
    let full = 0;
    for (let t = 0; t < d; t += 0.01) {
      const s = plateState(t, d, format);
      if (s.typed === 1 && s.bar === 1 && s.open === 1 && s.details === 1 && Math.abs(s.hexScale - 1) < 0.01) full += 0.01;
    }
    expect(PLATE_FULL_VIEW).toBeGreaterThanOrEqual(3);
    expect(full).toBeGreaterThanOrEqual(PLATE_FULL_VIEW - 0.05);
  });

  it("keeps the complete plate on screen when the opening and closing play faster", () => {
    let full = 0;
    for (let t = 0; t < 4.6; t += 0.01) {
      const s = plateState(t, 4.6, "short", 0.7);
      if (s.typed === 1 && s.bar === 1 && s.open === 1 && s.details === 1 && Math.abs(s.hexScale - 1) < 0.01) full += 0.01;
    }
    expect(full).toBeGreaterThanOrEqual(4.6 - 3.85 * 0.7 - 0.1);
    expect(plateState(4.6, 4.6, "short", 0.7).hexScale).toBeLessThan(0.01);
  });

  it("keeps the timeline's plate lengths in step with the animation", async () => {
    const { PLATE_IN, PLATE_OUT } = await import("@/lib/render/timeline");
    const { plateIn, plateOut } = await import("@/lib/render/plate");
    for (const f of ["short", "long"] as const) {
      expect(PLATE_IN[f]).toBe(plateIn(f));
      expect(PLATE_OUT[f]).toBe(plateOut(f));
    }
  });

  it("puts Reg. No. on its own line", () => {
    expect(plateText({ name: "Dr Vivek Mahajan", designation: "Consultant - Interventional Cardiology", regNo: "2004031683", organisation: "Fortis Hospital, Kalyan" })).toEqual({
      name: "DR VIVEK MAHAJAN",
      lines: ["Consultant - Interventional Cardiology", "Reg. No: 2004031683", "Fortis Hospital, Kalyan"],
    });
  });
});

describe.skipIf(!existsSync("storage/brand/manifest.json"))("name plate against the Shorts 2 sample", () => {
  it("renders frames and saves a side-by-side with the sample's plate", async () => {
    const dir = await tempDir();
    const layer = await plateLayer({
      speaker: { name: "Dr Vivek Mahajan", designation: "Consultant - Interventional Cardiology", regNo: "2004031683", organisation: "Fortis Hospital, Kalyan" },
      format: "short", start: 0, end: 4.6, fps: "25", dir,
    });
    expect(existsSync(path.join(dir, "00114.png"))).toBe(true);
    await mkdir("storage/compare", { recursive: true });
    // Sample plate runs 8.38–13.06 s; compare the same moments after its start, over a clean frame (14 s).
    const at = [0.6, 1.4, 1.9, 3.0, 4.2];
    const clean = "public/brand/shorts_sample2.mp4";
    const inputs = at.flatMap((t) => ["-ss", String(8.38 + t), "-i", clean]);
    const ours = at.flatMap((t) => ["-ss", "14", "-i", clean, "-i", path.join(dir, `${String(Math.round(t * 25)).padStart(5, "0")}.png`)]);
    const n = at.length;
    const f: string[] = [];
    at.forEach((_, i) => f.push(`[${i}:v]crop=1080:420:0:1180,scale=432:168[s${i}]`));
    at.forEach((_, i) => {
      const base = n + i * 2;
      f.push(`[${base}:v][${base + 1}:v]overlay=${layer.x}:${layer.y}[o${i}];[o${i}]crop=1080:420:0:1180,scale=432:168[u${i}]`);
    });
    f.push(`${at.map((_, i) => `[s${i}]`).join("")}vstack=${n}[a];${at.map((_, i) => `[u${i}]`).join("")}vstack=${n}[b];[a][b]hstack`);
    await ffmpeg([...inputs, ...ours, "-filter_complex", f.join(";"), "-frames:v", "1", "storage/compare/plate-side-by-side.png"]);
  }, 300_000);
});
