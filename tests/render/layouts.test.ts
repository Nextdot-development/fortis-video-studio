import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { keywordLines, keywordSpans, sentences, shortTextRaster, splitTwoLines, subtitlePages, subtitleRaster } from "@/lib/render/layouts";
import { tempDir } from "../helpers/clips";

const COMPARE = path.join(process.cwd(), "storage", "compare");

/** Puts our overlay on a clean sample frame, next to the sample's own frame, for eyeballing. */
async function sideBySide(name: string, sample: string, cleanAt: number, sampleAt: number, png: Buffer, left: number, top: number, crop: string) {
  const d = await tempDir();
  const overlay = path.join(d, "o.png");
  await writeFile(overlay, png);
  await mkdir(COMPARE, { recursive: true });
  await ffmpeg([
    "-ss", String(sampleAt), "-i", sample, "-ss", String(cleanAt), "-i", sample, "-i", overlay,
    "-filter_complex", `[1:v][2:v]overlay=${left}:${top}[ours];[0:v]crop=${crop}[a];[ours]crop=${crop}[b];[a][b]vstack`,
    "-frames:v", "1", path.join(COMPARE, `${name}.png`),
  ]);
}

describe("Shorts on-screen text", () => {
  it("splits lines like the editors", () => {
    expect(splitTwoLines("What Is White Coat Hypertension?")).toEqual(["What Is White", "Coat Hypertension?"]);
    expect(splitTwoLines("Bring Your BP Record To The Doctor")).toEqual(["Bring Your BP Record", "To The Doctor"]);
    expect(splitTwoLines("Medical And Surgical Checks Ensure Safety")).toEqual(["Medical And Surgical", "Checks Ensure Safety"]);
    expect(splitTwoLines("Take 3 readings 1 minutes apart; calculate the average.")).toEqual(["Take 3 readings 1 minutes apart;", "calculate the average."]);
    expect(splitTwoLines("Blood Pressure Reading: 220/120")).toEqual(["Blood Pressure", "Reading: 220/120"]);
  });

  it("lands where the sample's text is", async () => {
    const r = shortTextRaster("Medical And Surgical Checks Ensure Safety");
    expect(r.size).toBe(54);
    // Sample ink: x 250–851, y 1339–1457.
    expect(Math.abs(r.top + 2 - 1339)).toBeLessThanOrEqual(6);
    expect(Math.abs(r.top + r.height - 2 - 1457)).toBeLessThanOrEqual(6);
    expect(Math.abs(r.left + r.width / 2 - 550)).toBeLessThanOrEqual(6);
    await sideBySide("short-text", "public/brand/shorts_sample1.mp4", 45.5, 41, r.png, r.left, r.top, "760:200:160:1310");
  });

  it("shrinks a little only when a line would not fit, then wraps", () => {
    const fits = shortTextRaster("Family Relatives May Become Donors");
    expect(fits.size).toBe(54);
    const long = shortTextRaster("Living Donation Requires Careful Safety Assurance Checks Before Surgery Every Time");
    expect(long.size).toBeLessThan(54);
    expect(long.size).toBeGreaterThanOrEqual(54 * 0.85);
  });
});

describe("Long-video subtitles", () => {
  it("never breaks a sentence across pages: one long sentence gets three lines", () => {
    const long =
      "It is also associated with a higher risk of Diabetes during pregnancy and High Blood Pressure during pregnancy if not treated adequately, and this is a much longer paragraph that needs a second page.";
    const pages = subtitlePages(long);
    expect(pages).toHaveLength(1);
    expect(pages[0].length).toBe(3);
  });

  it("puts whole sentences on each page, sharing a page while they fit in two lines", () => {
    const text = "Obesity is a disease. It is not a choice. Dr. Mahajan treats it with diet, e.g. less sugar, and 2.5 hours of exercise a week. It can be reversed.";
    expect(sentences(text)).toEqual(["Obesity is a disease.", "It is not a choice.", "Dr. Mahajan treats it with diet, e.g. less sugar, and 2.5 hours of exercise a week.", "It can be reversed."]);
    const pages = subtitlePages(text);
    expect(pages.flat().join(" ")).toBe(text);
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(3);
      // Every page ends at the end of a sentence.
      expect(p.at(-1)).toMatch(/[.!?]$/);
    }
  });

  it("a three-line page keeps the box's bottom edge and grows upwards", () => {
    const two = subtitleRaster(["one line of text", "two lines of text"], []);
    const three = subtitleRaster(["one line of text", "two lines of text", "three lines of text"], []);
    expect(three.top + three.height).toBe(two.top + two.height);
    expect(two.top - three.top).toBeGreaterThan(50);
  });

  it("colours keywords with the punctuation after them", () => {
    const spans = keywordSpans("called PCOD or PCOS.", ["PCOD", "PCOS"]);
    expect(spans.map((s) => [s.text, s.color])).toEqual([
      ["called ", "#FFFFFF"],
      ["PCOD", "#2A9962"],
      [" or ", "#FFFFFF"],
      ["PCOS.", "#2A9962"],
    ]);
  });

  it("draws the box where the sample's box is", async () => {
    const lines = ["PMOS stands for Polyendocrine Metabolic Ovarian Syndrome, which was", "previously called PCOD or PCOS."];
    expect(subtitlePages(lines.join(" "))).toEqual([lines]);
    const r = subtitleRaster(lines, ["PMOS", "Polyendocrine Metabolic Ovarian Syndrome", "PCOD", "PCOS"]);
    // Left-aligned like the sample: the box starts where the sample's does; it is as wide as our (narrower) line.
    expect([r.left + 2, r.top + 2, r.top + r.height - 2]).toEqual([148, 901, 1034]);
    // Never wider than the longest line allowed (maxWidth) plus its padding.
    expect(r.left + r.width - 2).toBeLessThanOrEqual(148 + 1604 + 2 * 14);
    await sideBySide("long-subtitle", "public/brand/long_sample1.mp4", 0.3, 20, r.png, r.left, r.top, "1700:180:110:880");
  });
});

describe("every brand font draws every glyph", () => {
  // opentype.js kerning returns NaN for some pairs (e.g. "MO" in Bebas Neue); one NaN used to drop the rest of the line.
  it.each(["shortText", "shortDetails", "longText", "longDetails", "plateName", "titleCard"] as const)("%s", async (role) => {
    const { fontFor } = await import("@/lib/render/fonts");
    const { glyphRun, pathData } = await import("@/lib/render/text");
    const { font } = fontFor(role);
    const sample = "PMOS OR PCOS DR MANISHI NAUTIYAL S.L. Raheja Hospital - A Fortis Associate 0123456789 Wave AVATAR";
    const run = glyphRun(font, sample, 0, 100, 60);
    expect(pathData(run.path)).not.toMatch(/NaN/);
    expect(run.path.commands.length).toBeGreaterThan(200);
    expect(Number.isFinite(run.advance)).toBe(true);
  });

  it("draws the whole title card headline", async () => {
    const { titleCardRaster } = await import("@/lib/render/layouts");
    const r = titleCardRaster("PMOS or PCOS");
    expect(r.width).toBeGreaterThan(600);
  });
});

describe("Shorts text colours and sizes", () => {
  const yellowWhite = { plain: "#FFFFFF", keyword: "#FBDD03" };

  it("colours only the words bold in the planning document yellow", () => {
    expect(keywordSpans("Coat Hypertension?", ["Hypertension"], yellowWhite)).toEqual([
      { text: "Coat ", color: "#FFFFFF" },
      { text: "Hypertension?", color: "#FBDD03" },
    ]);
    expect(keywordSpans("What Is White", [], yellowWhite)).toEqual([{ text: "What Is White", color: "#FFFFFF" }]);
  });

  it("colours a bold phrase that the layout breaks over two lines", () => {
    expect(keywordLines(["Second Point", "Here"], ["Point Here"], yellowWhite)).toEqual([
      [
        { text: "Second ", color: "#FFFFFF" },
        { text: "Point", color: "#FBDD03" },
      ],
      [{ text: "Here", color: "#FBDD03" }],
    ]);
  });

  it("a bigger size grows the text upwards from the same bottom line", () => {
    const house = shortTextRaster("Sleep Well");
    const big = shortTextRaster("Sleep Well", 1.3);
    expect(big.size).toBeCloseTo(54 * 1.3, 5);
    expect(big.height).toBeGreaterThan(house.height);
    expect(Math.abs(big.top + big.height - (house.top + house.height))).toBeLessThanOrEqual(3);
    // Out-of-range sizes are kept to 70–150 %.
    expect(shortTextRaster("Sleep Well", 5).size).toBeCloseTo(54 * 1.5, 5);
  });

  it("long-video subtitles grow their box upwards and keep its bottom edge", () => {
    const house = subtitleRaster(["One line of subtitle", "and a second one"], []);
    const big = subtitleRaster(["One line of subtitle", "and a second one"], [], 1.2);
    expect(big.height).toBeGreaterThan(house.height);
    expect(big.top + big.height).toBe(house.top + house.height);
  });
});

describe("long-video subtitles are left-aligned", () => {
  it("starts a short line at the box's left edge, as the sample does", async () => {
    const { spawnSync } = await import("node:child_process");
    const { FFMPEG } = await import("@/lib/media/ffmpeg");
    const { LONG_SUBTITLE } = await import("@/lib/render/layouts");
    const r = subtitleRaster(["A short line"], []);
    const size = spawnSync(FFMPEG, ["-v", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { input: r.png, maxBuffer: 1 << 26 });
    const width = r.width;
    // The dark box is only as wide as the text: a short line gets a short box.
    expect(r.width).toBeLessThan(500);
    const height = size.stdout.length / 3 / width;
    let x1 = Infinity, x2 = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        if (size.stdout[i] > 200 && size.stdout[i + 1] > 200 && size.stdout[i + 2] > 200) {
          x1 = Math.min(x1, x);
          x2 = Math.max(x2, x);
        }
      }
    // The sample's glyphs start at x ≈ 161, 13 px into the box.
    expect(r.left + x1).toBeGreaterThanOrEqual(LONG_SUBTITLE.box.x1 + 8);
    expect(r.left + x1).toBeLessThanOrEqual(LONG_SUBTITLE.box.x1 + 22);
    expect(Number.isInteger(height)).toBe(true);
    expect(x2).toBeGreaterThan(x1);
  });

  it("never leaves one or two words alone on the last page", () => {
    const text =
      "So, obesity causes diabetes. Diabetes and obesity together lead to atherosclerosis or blockages in various arteries, by causing vascular inflammation.";
    const pages = subtitlePages(text);
    expect(pages.flat().join(" ")).toBe(text);
    expect(pages.at(-1)!.join(" ").split(" ").length).toBeGreaterThanOrEqual(3);
  });
});
