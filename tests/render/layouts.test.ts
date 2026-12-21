import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ffmpeg } from "@/lib/media/ffmpeg";
import { keywordLines, keywordSpans, sentences, shortTextRaster, shortTextSlideX, splitTwoLines, subtitlePages, subtitleRaster } from "@/lib/render/layouts";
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

  it("colours the first line white and the second yellow, whatever the keywords", () => {
    const colours = (r: { lines: string[]; spans: { color: string }[][] }) => r.spans.map((line) => [...new Set(line.map((s) => s.color))]);
    expect(colours(shortTextRaster("Medical And Surgical Checks Ensure Safety", 1, ["Medical"]))).toEqual([["#FFFFFF"], ["#FBDD03"]]);
    // One line (a single word): yellow if the planning document has it in bold, else white.
    expect(colours(shortTextRaster("Hydrate", 1, ["Hydrate"]))).toEqual([["#FBDD03"]]);
    expect(colours(shortTextRaster("Hydrate"))).toEqual([["#FFFFFF"]]);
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
  it("never shows more than two lines: a long sentence splits at its commas", () => {
    const long =
      "It is also associated with a higher risk of Diabetes during pregnancy and High Blood Pressure during pregnancy if not treated adequately, and this is a much longer paragraph that needs a second page.";
    const pages = subtitlePages(long);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) expect(p.length).toBeLessThanOrEqual(2);
    expect(pages.flat().join(" ")).toBe(long);
    // The split falls after a comma.
    expect(pages[0].at(-1)).toMatch(/,$/);
    // The editors' example (2026-12-14): three lines before.
    const keyhole = "Like we have seen in this patient, nowadays a very novel surgical technique called Keyhole Brain Surgery is available with us for all kind of subarachnoid haemorrhage due to aneurysm rupture.";
    for (const p of subtitlePages(keyhole)) expect(p.length).toBeLessThanOrEqual(2);
  });

  it("puts whole sentences on each page, sharing a page while they fit in two lines", () => {
    const text = "Obesity is a disease. It is not a choice. Dr. Mahajan treats it with diet, e.g. less sugar, and 2.5 hours of exercise a week. It can be reversed.";
    expect(sentences(text)).toEqual(["Obesity is a disease.", "It is not a choice.", "Dr. Mahajan treats it with diet, e.g. less sugar, and 2.5 hours of exercise a week.", "It can be reversed."]);
    const pages = subtitlePages(text);
    expect(pages.flat().join(" ")).toBe(text);
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(2);
      // Every page ends at the end of a sentence.
      expect(p.at(-1)).toMatch(/[.!?]$/);
    }
  });

  it("keeps the box's top edge for one, two or three lines, growing downwards and staying in the frame", () => {
    const one = subtitleRaster(["one line of text"], []);
    const two = subtitleRaster(["one line of text", "two lines of text"], []);
    const three = subtitleRaster(["one line of text", "two lines of text", "three lines of text"], []);
    expect(one.top).toBe(two.top);
    expect(three.top).toBe(two.top);
    expect(three.height - two.height).toBeGreaterThan(40);
    expect(three.top + three.height).toBeLessThan(1080);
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

  it("draws one box round both lines, centred, where the reference has it", () => {
    const text = "Recently, in India, Breast Cancer has overtaken Cervical Cancer to become the most common cancer among women.";
    const [lines] = subtitlePages(text);
    expect(lines).toEqual(["Recently, in India, Breast Cancer has overtaken Cervical Cancer to become the most", "common cancer among women."]);
    const r = subtitleRaster(lines, ["Cervical Cancer"]);
    // The reference: x 158-1745, y 857-969.
    expect(Math.abs(r.top + 2 - 858)).toBeLessThanOrEqual(1);
    expect(r.top + r.height - 2).toBe(970);
    expect(Math.abs(r.width - 4 - 1576)).toBeLessThanOrEqual(12);
    // The same margin left and right.
    expect(Math.abs(r.left + r.width / 2 - 960)).toBeLessThanOrEqual(1);
  });

  it("lets a long line run to the reference's margins, about 106 px from each side of the frame", () => {
    const text = "These risk factors include a sedentary lifestyle, increased central obesity, being overweight, and a family history of Breast Cancer.";
    const [lines] = subtitlePages(text);
    expect(lines).toEqual(["These risk factors include a sedentary lifestyle, increased central obesity, being overweight,", "and a family history of Breast Cancer."]);
    const r = subtitleRaster(lines, []);
    const left = r.left + 2;
    const right = 1920 - (r.left + r.width - 2);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(Math.abs(left - 106)).toBeLessThanOrEqual(6);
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
    expect(r.width).toBeGreaterThan(400);
  });
});

describe("long title card (Centre OST), as the editors' reference (2026-12-14)", () => {
  it("wraps as the reference does and draws the bold words red", async () => {
    const { titleCardRaster, titleRedWords, TITLE_CARD } = await import("@/lib/render/layouts");
    const { wrap } = await import("@/lib/render/text");
    const { fontFor } = await import("@/lib/render/fonts");
    const title = "Is Robotic Cancer Surgery just hype?";
    const lines = wrap(fontFor("titleCard").font, title, TITLE_CARD.size, TITLE_CARD.maxWidth);
    expect(lines).toEqual(["Is Robotic", "Cancer Surgery", "just hype?"]);
    expect(titleRedWords(title, ["Robotic Cancer Surgery"], lines)).toEqual([false, true, true, true, false, false]);
    // No bold words (or all bold): after a colon, else the last line.
    expect(titleRedWords("Breast Cancer Awareness: Risk Factors", [], ["Breast Cancer Awareness:", "Risk Factors"])).toEqual([false, false, false, true, true]);
    expect(titleRedWords(title, [], lines)).toEqual([false, false, false, false, true, true]);
    // Left of the picture, starting at x 85 as in the reference; centred across the frame without a picture.
    const r = titleCardRaster(title, ["Robotic Cancer Surgery"]);
    expect(Math.abs(r.left + 2 - TITLE_CARD.x)).toBeLessThan(12);
    expect(r.left + r.width).toBeLessThan(1000);
    const alone = titleCardRaster(title, ["Robotic Cancer Surgery"], false);
    expect(Math.abs(alone.left + alone.width / 2 - 960)).toBeLessThan(10);
  });

  it("writes a picture for checking by eye (CHECK_DIR)", async () => {
    const dirOut = process.env.CHECK_DIR;
    if (!dirOut) return;
    const { execFileSync } = await import("node:child_process");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const path = await import("node:path");
    const { FFMPEG } = await import("@/lib/media/ffmpeg");
    const { titleBackgroundRaster, titleCardRaster } = await import("@/lib/render/layouts");
    mkdirSync(dirOut, { recursive: true });
    const head = titleCardRaster("Is Robotic Cancer Surgery just hype?", ["Robotic Cancer Surgery"]);
    const alone = titleCardRaster("Is Robotic Cancer Surgery just hype?", ["Robotic Cancer Surgery"], false);
    writeFileSync(path.join(dirOut, "head.png"), head.png);
    writeFileSync(path.join(dirOut, "alone.png"), alone.png);
    writeFileSync(path.join(dirOut, "bg.png"), titleBackgroundRaster().png);
    execFileSync(FFMPEG, ["-v", "error", "-y", "-ss", "1", "-i", "storage/brand/templates/title-long.mp4", "-i", path.join(dirOut, "head.png"), "-filter_complex", `[0:v][1:v]overlay=${head.left}:${head.top}`, "-frames:v", "1", path.join(dirOut, "title-frame.png")]);
    execFileSync(FFMPEG, ["-v", "error", "-y", "-i", path.join(dirOut, "bg.png"), "-i", path.join(dirOut, "alone.png"), "-filter_complex", `[0:v][1:v]overlay=${alone.left}:${alone.top}`, path.join(dirOut, "title-alone.png")]);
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

  it("long-video subtitles grow their box downwards and keep its top edge", () => {
    const house = subtitleRaster(["One line of subtitle", "and a second one"], []);
    const big = subtitleRaster(["One line of subtitle", "and a second one"], [], 1.5);
    expect(big.height).toBeGreaterThan(house.height);
    expect(big.top).toBe(house.top);
    expect(big.top + big.height).toBeLessThan(1080);
  });
});

describe("long-video subtitles", () => {
  it("sets a single line with the same margin left and right, in the box and in the frame", async () => {
    const { spawnSync } = await import("node:child_process");
    const { FFMPEG } = await import("@/lib/media/ffmpeg");
    const r = subtitleRaster(["The incidence of Breast Cancer is one in eight women in the Western world."], []);
    const raw = spawnSync(FFMPEG, ["-v", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { input: r.png, maxBuffer: 1 << 26 }).stdout;
    let x1 = Infinity, x2 = -1;
    for (let i = 0; i < raw.length; i += 3)
      if (Math.min(raw[i], raw[i + 1], raw[i + 2]) > 200) {
        const x = (i / 3) % r.width;
        x1 = Math.min(x1, x);
        x2 = Math.max(x2, x);
      }
    expect(Math.abs(r.left + r.width / 2 - 960)).toBeLessThanOrEqual(1);
    expect(Math.abs(x1 - (r.width - 1 - x2))).toBeLessThanOrEqual(4);
    // 68 px high, its top where a two-line box starts (858), not its bottom (the user, 2026-12-18).
    expect(r.top + 2).toBe(858);
    expect(r.height - 4).toBeGreaterThanOrEqual(66);
    expect(r.height - 4).toBeLessThanOrEqual(69);
  });

  it("never leaves one or two words alone on the last page", () => {
    const text =
      "So, obesity causes diabetes. Diabetes and obesity together lead to atherosclerosis or blockages in various arteries, by causing vascular inflammation.";
    const pages = subtitlePages(text);
    expect(pages.flat().join(" ")).toBe(text);
    expect(pages.at(-1)!.join(" ").split(" ").length).toBeGreaterThanOrEqual(3);
  });
});

describe("Shorts text entry (both samples, frame by frame)", () => {
  // Evaluates the overlay x expression the way ffmpeg does, for t in seconds.
  const xAt = (expr: string, t: number) => Function("t", "max", `return ${expr.slice(1, -1)}`)(t, Math.max) as number;

  it("starts just off the right edge, moves at a steady 82 px a frame (25 fps) and stops dead in place", () => {
    const x = shortTextSlideX(247, 10);
    expect(xAt(x, 10)).toBe(1080);
    const steps = [1, 2, 3, 4].map((n) => xAt(x, 10 + (n - 1) / 25) - xAt(x, 10 + n / 25));
    for (const s of steps) expect(s).toBeCloseTo(82, 0);
    // Shorts 2 opening: 739 px from x 986 to 247 in 9 frames, then held.
    expect(xAt(x, 10 + 0.45)).toBe(247);
    expect(xAt(x, 12)).toBe(247);
  });
});

describe("a normal Short's text colours (the user's choice, 2026-12-18)", () => {
  const colours = (r: ReturnType<typeof shortTextRaster>) => r.spans.map((line) => line.map((s) => [s.text.trim(), s.color]));
  it("first line white and second yellow, as the samples", () => {
    expect(colours(shortTextRaster("Never Put Objects Inside Your Ear", 1, ["Objects"]))).toEqual([
      [["Never Put Objects", "#FFFFFF"]],
      [["Inside Your Ear", "#FBDD03"]],
    ]);
  });

  it("or all white with the bold words yellow, on both lines", () => {
    const r = shortTextRaster("Never Put Objects Inside Your Ear", 1, ["Objects", "Ear"], "keywords");
    const flat = r.spans.flat().filter((s) => s.text.trim());
    expect(flat.filter((s) => s.color === "#FBDD03").map((s) => s.text.replace(/\s+/g, ""))).toEqual(["Objects", "Ear"]);
    expect(flat.filter((s) => s.color === "#FFFFFF").map((s) => s.text.trim()).join(" ")).toBe("Never Put Inside Your");
  });
});
