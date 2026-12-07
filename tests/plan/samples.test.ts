import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { readPlan, type Plan } from "@/lib/plan";

const load = async (name: string) =>
  readPlan({ file: new Uint8Array(await readFile(`public/brand/${name}.pdf`)) });

const summary = (plan: Plan) =>
  plan.blocks.map((b) => [b.from, b.to, b.text, b.slides.map((s) => s.number)]);

describe("Shorts planning sample 1 (table with cut rows)", () => {
  it("reads speaker, hospital, cuts and on-screen text", async () => {
    const plan = await load("shorts_planning_sample1");
    expect(plan.speaker).toEqual({
      name: "Dr Aditya J Nanavati",
      designation: "Director- Liver Transplant",
      regNo: null,
      organisation: "Fortis Hospital, Mulund",
    });
    expect(plan.hospital).toBe("mulund");
    expect(plan.mode).toBe("table");
    expect(plan.cuts).toEqual([
      { from: 6, to: 12 },
      { from: 22, to: 25 },
      { from: 39, to: 42 },
    ]);
    expect(summary(plan)).toEqual([
      [1, 5, "Who Can Donate A Liver?", [1, 2]],
      [13, 17, "Family Relatives May Become Donors", []],
      [18, 21, "Donors Must Be Medically Fit", [3]],
      [26, 30, "Donor Safety Comes First", []],
      [31, 34, "Living Donation Requires Safety Assurance", [4]],
      [35, 38, "Considering Liver Donation For Family?", []],
      [43, 47, "Medical And Surgical Checks Ensure Safety", [5]],
      [48, 51, "Donors Can Return To Normal Life", []],
      [52, 55, "Normal Functions Can Continue After Surgery", [6]],
    ]);
    expect(plan.links.map((l) => [l.kind, l.label])).toEqual([
      ["raw", "Raw Files"],
      ["broll", "Broll"],
    ]);
    expect(plan.links[0].url).toMatch(/^https:\/\/drive\.google\.com\/drive\/folders\//);
    expect(plan.problems).toEqual([]);
    expect(plan.title).toBeNull();
  });
});

describe("Shorts planning sample 2 (start/end cues, Reg. No., timed slide)", () => {
  it("reads markers, registration number and slide times", async () => {
    const plan = await load("shorts_planning_sample2");
    expect(plan.start).toEqual({ time: 4, cue: "What" });
    expect(plan.end).toEqual({ time: 63, cue: "Pressure" });
    expect(plan.speaker.regNo).toBe("2004031683");
    expect(plan.speaker.designation).toBe("Consultant - Interventional Cardiology");
    expect(plan.hospital).toBe("kalyan");
    expect(plan.blocks).toHaveLength(12);
    expect(plan.blocks[0]).toMatchObject({ from: 4, to: 5, text: "What Is White Coat Hypertension?" });
    expect(plan.blocks[5].slides).toEqual([{ number: 2, from: 36, to: 37, label: null, popup: false }]);
    expect(plan.blocks[11]).toMatchObject({ from: 59, to: 60, text: "Bring Your BP Record To The Doctor" });
    expect(plan.cuts).toEqual([]);
    expect(plan.problems).toEqual([]);
  });
});

describe("Long planning sample (script with bold keywords, out of order)", () => {
  it("reads intro, title card, paragraphs, keywords and sorts by time", async () => {
    const plan = await load("long_planning_sample");
    expect(plan.mode).toBe("script");
    expect(plan.hospital).toBe("raheja");
    expect(plan.speaker.name).toBe("Dr Manishi Nautiyal");
    expect(plan.blocks[0]).toMatchObject({ from: 1, to: 7, intro: true, text: "" });
    expect(plan.blocks[1]).toMatchObject({ from: 8, to: 13, titleCard: "PMOS or PCOS", keywords: ["PMOS Awareness Month"] });
    expect(plan.blocks[2].text).toBe(
      "PMOS stands for Polyendocrine Metabolic Ovarian Syndrome, which was previously called PCOD or PCOS.",
    );
    expect(plan.blocks[2].keywords).toEqual(["PMOS", "Polyendocrine Metabolic Ovarian Syndrome", "PCOD", "PCOS"]);
    const froms = plan.blocks.map((b) => b.from);
    expect(froms).toEqual([...froms].sort((a, b) => a - b));
    expect(plan.blocks.at(-1)).toMatchObject({ from: 176, to: 179 });
  });

  it("joins bold keywords that wrap onto the next line", async () => {
    const plan = await load("long_planning_sample");
    const at = (from: number) => plan.blocks.find((b) => b.from === from)!;
    expect(at(49).keywords).toEqual(["Type 2 Diabetes Mellitus", "High Blood Pressure", "High Cholesterol"]);
    expect(at(68).keywords).toEqual(["Diabetes during pregnancy", "High Blood Pressure during pregnancy"]);
    expect(at(169).keywords).toEqual(["PMOS", "GLP therapies"]);
  });

  it("reads slide labels and pop-up stickers", async () => {
    const plan = await load("long_planning_sample");
    const at = (from: number) => plan.blocks.find((b) => b.from === from)!;
    expect(at(34).slides.map((s) => [s.number, s.label])).toEqual([
      [2, "acne"],
      [3, "facial hair"],
    ]);
    expect(at(124).slides[0]).toMatchObject({ number: 11, popup: true });
    expect(at(43).slides).toEqual([{ number: 4, from: null, to: null, label: null, popup: false }]);
  });

  it("keeps a single time as an open block", async () => {
    const plan = await load("long_planning_sample");
    expect(plan.blocks.find((b) => b.text === "Thank you.")).toMatchObject({ from: 89, to: null });
  });
});
