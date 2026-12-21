import { describe, expect, it } from "vitest";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { formatTime, parseTime } from "@/lib/plan/time";

const plan = (text: string) => parsePlan(readText(text));

describe("times", () => {
  it("parses m:ss and h:mm:ss", () => {
    expect(parseTime("0:05")).toBe(5);
    expect(parseTime("12:30")).toBe(750);
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("0:75")).toBeNull();
    expect(parseTime("10 Minutes")).toBeNull();
    expect(formatTime(3723)).toBe("1:02:03");
    expect(formatTime(65)).toBe("1:05");
  });
});

describe("brief format: header lines, markers, blocks with bullets", () => {
  const doc = `Healthy Heart Habits
Dr Asha Rao
Consultant - Cardiology
Fortis Hospital, Mulund
Start – 0:01 (Hello)
End – 0:58 (thank you)
Title - Heart Health
Cut 0:05 – 0:07
0:18 – 0:30
Signs To Watch
● Chest pain
● Breathlessness
[0:31 – 0:40]
Next Steps
• See a doctor
(0:41 – 0:45) B-roll Slide 2
Walk Daily`;

  it("reads title, speaker lines, markers, topic and cuts", () => {
    const p = plan(doc);
    expect(p.title).toBe("Healthy Heart Habits");
    expect(p.speaker).toMatchObject({ name: "Dr Asha Rao", designation: "Consultant - Cardiology", organisation: "Fortis Hospital, Mulund" });
    expect(p.hospital).toBe("mulund");
    expect(p.start).toEqual({ time: 1, cue: "Hello" });
    expect(p.end).toEqual({ time: 58, cue: "thank you" });
    expect(p.topic).toBe("Heart Health");
    expect(p.cuts).toEqual([{ from: 5, to: 7 }]);
    expect(p.mode).toBe("table");
  });

  it("reads headings, bullets and bracketed times", () => {
    const p = plan(doc);
    expect(p.blocks.map((b) => [b.from, b.to, b.text, b.bullets])).toEqual([
      [18, 30, "Signs To Watch", ["Chest pain", "Breathlessness"]],
      [31, 40, "Next Steps", ["See a doctor"]],
      [41, 45, "Walk Daily", []],
    ]);
    expect(p.blocks[2].slides).toEqual([{ number: 2, from: null, to: null, label: null, popup: false }]);
    expect(p.problems).toEqual([]);
  });

  it("uses header lines as speaker when there is no Dr prefix", () => {
    const p = plan("My Topic\nAsha Rao\nPhysiotherapist\nFortis Hospital, Kalyan\n0:01 - 0:04\nHello");
    expect(p.speaker).toMatchObject({ name: "Asha Rao", designation: "Physiotherapist", organisation: "Fortis Hospital, Kalyan" });
    expect(p.hospital).toBe("kalyan");
  });
});

describe("b-roll line variants", () => {
  it.each([
    ["B-roll Slide 1 (0:12 - 0:16)", { number: 1, from: 12, to: 16 }],
    ["B-roll slide 1 - 0:17- 0:20", { number: 1, from: 17, to: 20 }],
    ["Broll slide 2", { number: 2, from: null, to: null }],
    ["Slide 2(0:36 - 0:37)", { number: 2, from: 36, to: 37 }],
    ["Slide 12 (can be used as pop up sticker)", { number: 12, popup: true, label: "can be used as pop up sticker" }],
  ])("%s", (line, expected) => {
    const p = plan(`0:10 - 0:30\tSome text\n${line}`);
    expect(p.blocks[0].slides[0]).toMatchObject(expected);
  });

  it("creates a b-roll block from a timed slide outside any block", () => {
    const p = plan("B-roll Slide 3 (0:12 - 0:16)");
    expect(p.blocks).toMatchObject([{ from: 12, to: 16, text: "", slides: [{ number: 3 }] }]);
  });

  it("reports an untimed slide outside any block", () => {
    expect(plan("Slide 4").problems).toEqual([{ text: "Slide 4", reason: "B-roll slide without a time" }]);
  });
});

describe("tables, cuts and keywords from pasted text", () => {
  it("reads tab-separated rows and cut rows", () => {
    const p = plan("0:01-0:05\tWho Can Donate?\tSlide 1\n0:06-0:12\tCut This part\n0:13-0:17\tFamily Donors");
    expect(p.cuts).toEqual([{ from: 6, to: 12 }]);
    expect(p.blocks.map((b) => b.text)).toEqual(["Who Can Donate?", "Family Donors"]);
  });

  it("reads **bold** as keywords, not when the whole line is bold", () => {
    const p = plan("0:10-0:20\nIn **PCOS**, cycles are **irregular**.\n0:21-0:30\n**All bold heading**");
    expect(p.blocks[0].keywords).toEqual(["PCOS", "irregular"]);
    expect(p.blocks[1].keywords).toEqual([]);
  });

  it("reads labelled links", () => {
    const p = plan("Raw File: https://drive.google.com/file/d/abc/view\nB-roll - https://canva.link/xyz\n0:01-0:02 Hi");
    expect(p.links).toEqual([
      { label: "Raw File", url: "https://drive.google.com/file/d/abc/view", kind: "raw" },
      { label: "B-roll", url: "https://canva.link/xyz", kind: "broll" },
    ]);
  });
});

describe("problems and warnings", () => {
  it("lists unreadable lines instead of guessing", () => {
    const p = plan("Title Line\nDr A\nDesignation\nFortis Hospital, Kalyan\nRandom stray words");
    expect(p.problems).toEqual([{ text: "Random stray words", reason: "Extra line after the speaker details" }]);
  });

  it("keeps a line whose end is not after its start, with no end, and says how it is timed", () => {
    const p = plan("0:20 - 0:10\tBackwards\n0:29 - 0:29\tBone Graft Is Placed Underneath");
    expect(p.blocks.map((b) => [b.from, b.to, b.noEnd])).toEqual([[20, null, true], [29, null, true]]);
    expect(p.problems).toEqual([]);
    expect(p.warnings[0]).toMatchObject({ text: "0:20–0:10 Backwards", reason: "End time is not after start time" });
  });

  it("warns about overlaps, never about length or how many blocks and bullets", () => {
    const long = "x".repeat(81);
    const bullets = Array.from({ length: 11 }, (_, i) => `● b${i}`).join("\n");
    const p = plan(`0:01-0:10\n${long}\n0:05-0:20\nShort\n${bullets}\n● ${"y".repeat(91)}\nCut 0:30 - 0:31`);
    const reasons = p.warnings.map((w) => w.reason);
    expect(reasons.some((r) => /longer than/.test(r))).toBe(false);
    expect(reasons).toContain("Overlaps the next block");
    expect(reasons.some((r) => /More than/.test(r))).toBe(false);
  });

  it("takes any number of blocks", () => {
    const at = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    const rows = Array.from({ length: 45 }, (_, i) => `${at(i * 2)}-${at(i * 2 + 1)}\tT${i}`);
    const p = plan(`Cut 1:59 - 2:00\n${rows.join("\n")}`);
    expect(p.blocks).toHaveLength(45);
    expect(p.warnings.map((w) => w.reason).some((r) => /More than/.test(r))).toBe(false);
  });
});

describe("Shorts table with a 'dr intro' row (sleep, Hiranandani Vashi)", () => {
  const doc = [
    "Raw Files\t\tBroll",
    "0:01-0:04\tAre You Waking Up Without Feeling Rested?",
    "0:04-0:06\t**Sleep Problems** May Affect Your Morning\tSlide 1",
    "0:06-0:08\tdr intro",
    "0:08-0:11\tSimple Tips To Improve Your Sleep",
    "0:11-0:14\tStart Practising **Meditation** Daily\tSlide 2",
    "0:21-0:24\tAvoid **Screens Before Bedtime**\tSlide 4",
    "0:27-0:30\tcut",
    "0:30-0:33\tImprove Your Overall Sleep Quality",
    "",
    "\tDr Suranjana Basak",
    "\tConsultant- Neurologist",
    "\tRegistration No.: 2014030915",
    "\tFortis Hiranandani Hospital, Vashi",
  ].join("\n");
  const p = plan(doc);

  it("reads the doctor block, not 'dr intro', as the speaker", () => {
    expect(p.speaker).toEqual({ name: "Dr Suranjana Basak", designation: "Consultant- Neurologist", regNo: "2014030915", organisation: "Fortis Hiranandani Hospital, Vashi" });
    expect(p.hospital).toBe("vashi");
    expect(p.problems).toEqual([]);
  });

  it("marks the intro row as where the name plate goes", () => {
    expect(p.blocks.find((b) => b.from === 6)).toMatchObject({ intro: true, text: "" });
    expect(p.blocks.at(-1)!.text).toBe("Improve Your Overall Sleep Quality");
  });

  it("keeps cuts, keywords and slides", () => {
    expect(p.cuts).toEqual([{ from: 27, to: 30 }]);
    expect(p.blocks.find((b) => b.from === 21)).toMatchObject({ keywords: ["Screens Before Bedtime"], slides: [{ number: 4 }] });
  });

  it.each(["dr intro", "Dr. Intro", "(Intro)", "doctor introduction", "Name plate"])("treats %j as the intro", (row) => {
    expect(plan(`0:06-0:08\t${row}\nDr A B`).blocks[0].intro).toBe(true);
  });
});

describe("hospital", () => {
  it("is taken from the doctor's hospital line", () => {
    expect(parsePlan(readText("Dr Suranjana Basak\nConsultant- Neurologist\nFortis Hiranandani Hospital, Vashi\n0:01-0:04\tFirst point")).hospital).toBe("vashi");
  });

  it("is found anywhere in the document when the hospital line does not name it", () => {
    expect(parsePlan(readText("Sleep tips for Fortis Hospital, Mulund\n0:01-0:04\tFirst point")).hospital).toBe("mulund");
  });
});

describe("“Pointers” and “B-roll n” (the epilepsy Short)", () => {
  it("reads Pointers as the on-screen text heading, and B-roll n after the text as its slide", () => {
    const p = plan(
      [
        "Timestamp\tPointers",
        "0:00-0:10\tEpilepsy Is More Than Just Seizures",
        "0:10-0:17\tAffects Mood, Memory & Behaviour B-roll 1",
        "0:17-0:21\tEpilepsy Does Not End With a Seizure B-roll 2",
        "0:21-0:22\tAwareness & Support Are Important b-roll 3",
      ].join("\n"),
    );
    expect(p.problems).toEqual([]);
    expect(p.blocks.map((b) => [b.text, b.slides.map((s) => s.number)])).toEqual([
      ["Epilepsy Is More Than Just Seizures", []],
      ["Affects Mood, Memory & Behaviour", [1]],
      ["Epilepsy Does Not End With a Seizure", [2]],
      ["Awareness & Support Are Important", [3]],
    ]);
  });

  it("reads B-roll n in its own column, and B-roll 1, 2 as two slides", () => {
    const p = plan("0:10-0:17\tAffects Mood, Memory & Behaviour\tB-roll 1\n0:17-0:21\tTwo Clips Here\tB-roll 2, 3");
    expect(p.blocks.map((b) => b.slides.map((s) => s.number))).toEqual([[1], [2, 3]]);
    expect(p.blocks[1].text).toBe("Two Clips Here");
  });

  it("leaves text that only mentions b-roll in the middle alone", () => {
    const p = plan("0:10-0:17\tWhy B-roll 2 Matters For Patients");
    expect(p.blocks[0].text).toBe("Why B-roll 2 Matters For Patients");
  });
});

describe("the raw recording's link, whatever the links are called", () => {
  const doc = (links: [string, string][]) => parsePlan({ ...readText("0:00-0:05\tFirst"), links: links.map(([label, url]) => ({ label, url })) });
  const RAW_FILE = "https://drive.google.com/file/d/1abcRAW/view";
  const FOLDER_A = "https://drive.google.com/drive/folders/1folderA";
  const FOLDER_B = "https://drive.google.com/drive/folders/1folderB";

  it("a link labelled raw or b-roll keeps that meaning", () => {
    expect(doc([["Broll", FOLDER_A], ["Raw Files", FOLDER_B]]).links.map((l) => l.kind)).toEqual(["broll", "raw"]);
  });
  it("two unlabelled links: the single file is the raw recording, the folder the b-roll", () => {
    expect(doc([["Drive link", FOLDER_A], ["Video", RAW_FILE]]).links.map((l) => l.kind)).toEqual(["broll", "raw"]);
  });
  it("two unlabelled folders: the first is the raw recording", () => {
    expect(doc([["Link 1", FOLDER_A], ["Link 2", FOLDER_B]]).links.map((l) => l.kind)).toEqual(["raw", "broll"]);
  });
  it("b-roll labelled, the other link unlabelled: that one is the raw recording", () => {
    expect(doc([["B-roll", FOLDER_A], ["Shoot", FOLDER_B]]).links.map((l) => l.kind)).toEqual(["broll", "raw"]);
  });
  it("a Google Docs link is not taken for a recording", () => {
    expect(doc([["Script", "https://docs.google.com/document/d/1x/edit"], ["Files", RAW_FILE]]).links.map((l) => l.kind)).toEqual(["other", "raw"]);
  });
});

describe("the doctor's details at the end of the table (liver transplant Short)", () => {
  const doc =
    "0:00-0:05\tLiver Transplant Basics\tDr Frame\n0:05-0:09\tWho Can Donate\tSlide 1\n2:09–2:14\tAlways Follow Qualified Medical Supervision\tSlide 11\n\t\tDr Aditya Nanavati\n\t\tDirector- Multi-organ Transplant & Hepato-biliary Surgery\n\t\tFortis Hospital , Mulund\n\t\tRegistration No. 2010041036";
  it("“Dr Frame” is a direction, not the doctor; the details block is read whole", () => {
    const p = plan(doc);
    expect(p.speaker).toEqual({ name: "Dr Aditya Nanavati", designation: "Director- Multi-organ Transplant & Hepato-biliary Surgery", regNo: "2010041036", organisation: "Fortis Hospital, Mulund" });
    expect(p.hospital).toBe("mulund");
    expect(p.blocks.at(-1)!.text).toBe("Always Follow Qualified Medical Supervision");
    expect(p.blocks[0].text).toBe("Liver Transplant Basics");
  });
  it("a “Dr …” line with no details before the real block gives way to it", () => {
    const p = plan("0:00-0:05\tIntro text\nDr Somebody\n0:05-0:09\tMore\n\t\tDr Aditya Nanavati\n\t\tDirector- Surgery\n\t\tFortis Hospital, Mulund");
    expect(p.speaker.name).toBe("Dr Aditya Nanavati");
  });
});

describe("a sheet with times alone in their cells (Eagle syndrome Short)", () => {
  const doc = "Raw file\nTimestamp\tOST in English\tSuggested B-roll\n00:00\tWhat Is Eagle Syndrome?\n00:05\tFeeling Something Stuck in Your Throat?\tslide 1\n00:17\tThe Styloid Process Is a Bone Beneath the Ear\tslide 2\n00:40\tSurgery Can Shorten the Elongated Bone\tslide 5\n\nDr Shrekha Padmakshan\nAssociate Consultant- ENT\nReg. No.: 2022087447\nFortis Hospital, Kalyan";
  it("reads each line from its time cell, the headings, and the doctor (designation not taken for the hospital)", () => {
    const p = plan(doc);
    expect(p.problems).toEqual([]);
    expect(p.title).toBeNull();
    expect(p.blocks.map((b) => [b.from, b.to, b.text, b.slides.map((s) => s.number)])).toEqual([
      [0, null, "What Is Eagle Syndrome?", []],
      [5, null, "Feeling Something Stuck in Your Throat?", [1]],
      [17, null, "The Styloid Process Is a Bone Beneath the Ear", [2]],
      [40, null, "Surgery Can Shorten the Elongated Bone", [5]],
    ]);
    expect(p.speaker).toEqual({ name: "Dr Shrekha Padmakshan", designation: "Associate Consultant- ENT", regNo: "2022087447", organisation: "Fortis Hospital, Kalyan" });
    expect(p.hospital).toBe("kalyan");
  });
});

describe("“Centre OST:” on its own line (2026-12-14)", () => {
  it("makes the lines after it the title card, not on-screen text", () => {
    const plan = parsePlan(readText("0:09-0:13 Slide 1\nCentre OST:\nBreast Cancer Awareness: Risk Factors, Early Detection & Treatment\n0:14-0:18\nBreast cancer is the most common cancer among women."));
    expect(plan.blocks[0]).toMatchObject({ from: 9, to: 13, text: "", titleCard: "Breast Cancer Awareness: Risk Factors, Early Detection & Treatment" });
    expect(plan.blocks[0].slides.map((s) => s.number)).toEqual([1]);
    expect(plan.blocks[1]).toMatchObject({ text: "Breast cancer is the most common cancer among women.", titleCard: null });
  });

  it("an edit read before the fix gets its title card too", async () => {
    const { withCentreTitles } = await import("@/lib/plan/centre");
    const old = parsePlan(readText("0:09-0:13\tOld"));
    old.blocks[0].text = "Centre OST: Breast Cancer Awareness: Risk Factors";
    const fixed = withCentreTitles(old);
    expect(fixed.blocks[0]).toMatchObject({ text: "", titleCard: "Breast Cancer Awareness: Risk Factors" });
    // Nothing else changes.
    const plain = parsePlan(readText("0:09-0:13\tBreast cancer"));
    expect(withCentreTitles(plain)).toBe(plain);
  });
});

describe("title card pictures are not b-roll (2026-12-14)", () => {
  it("a title card keeps its row's slide; one with none gets a fixed slide from 1001", async () => {
    const { TITLE_SLIDE_BASE, titleSlides, withTitles } = await import("@/lib/plan/centre");
    const plan = parsePlan(readText("0:09-0:13 Slide 1\nCentre OST:\nBreast Cancer Awareness\n0:14-0:18 Slide 2\nBreast cancer is common.\n1:00-1:04\nCentre OST: Treatment"));
    expect([...titleSlides(plan)]).toEqual([1, TITLE_SLIDE_BASE]);
    const again = withTitles(plan);
    expect(again.blocks.at(-1)!.slides[0].number).toBe(TITLE_SLIDE_BASE);
    // The same each time: nothing is saved.
    expect(withTitles(plan).blocks.at(-1)!.slides[0].number).toBe(TITLE_SLIDE_BASE);
  });
});
