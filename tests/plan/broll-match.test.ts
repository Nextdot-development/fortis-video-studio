import { describe, expect, it } from "vitest";
import { folderFileFor } from "@/lib/plan/broll-match";

const files = [
  { id: "a", name: "Slide 1 - sleeping woman.mp4" },
  { id: "b", name: "S02_clock.mov" },
  { id: "c", name: "3.jpg" },
  { id: "d", name: "IMG_0012.mp4" },
  { id: "e", name: "Slide 10 phone.mp4" },
];

describe("b-roll folder files matched to slides by name", () => {
  it("matches slide names, short S-numbers and leading numbers", () => {
    expect(folderFileFor(files, 1)).toBe("a");
    expect(folderFileFor(files, 2)).toBe("b");
    expect(folderFileFor(files, 3)).toBe("c");
    expect(folderFileFor(files, 10)).toBe("e");
  });

  it("does not guess from numbers buried in camera names", () => {
    expect(folderFileFor(files, 12)).toBeNull();
    expect(folderFileFor(files, 4)).toBeNull();
  });
});

describe("matching a b-roll folder and links to slides, each clip once", () => {
  it("looks into subfolders named after slides and skips documents", async () => {
    const { matchFolder } = await import("@/lib/plan/broll-match");
    const m = matchFolder(
      [
        { id: "doc", name: "Script.docx" },
        { id: "x", name: "Slide 1 / walking.mp4" },
        { id: "y", name: "Slide 2 / clinic.mov" },
      ],
      [1, 2],
    );
    expect(m).toEqual({ picks: { 1: "x", 2: "y" }, byOrder: false });
  });

  it("never gives one clip to two slides", async () => {
    const { matchFolder } = await import("@/lib/plan/broll-match");
    const m = matchFolder([{ id: "a", name: "Slide 1.mp4" }, { id: "b", name: "1 alt.mp4" }], [1, 2]);
    expect(m.picks[1]).toBe("a");
    expect(m.picks[2]).toBeUndefined();
  });

  it("uses folder order only when no names have numbers and the counts match", async () => {
    const { matchFolder } = await import("@/lib/plan/broll-match");
    const named = [{ id: "a", name: "Obesity.mp4" }, { id: "b", name: "Diabetes.mp4" }, { id: "c", name: "Heart.mp4" }];
    expect(matchFolder(named, [1, 2, 3])).toEqual({ picks: { 1: "a", 2: "b", 3: "c" }, byOrder: true });
    expect(matchFolder(named, [1, 2]).picks).toEqual({});
    expect(matchFolder([{ id: "a", name: "IMG_0012.mp4" }], [1]).picks).toEqual({});
  });

  it("gives clips named by topic to the slide shown at that topic, not in alphabetical order", async () => {
    const { matchFolder } = await import("@/lib/plan/broll-match");
    const { slideCues } = await import("@/lib/plan/cues");
    const { parsePlan } = await import("@/lib/plan");
    const { readText } = await import("@/lib/plan/read-text");
    const plan = parsePlan(readText("0:08-0:13 Slide 1,2,3\nToday, I am going to talk about three very important disorders: Obesity, Diabetes, and Heart Disorders."));
    const cues = Object.fromEntries(slideCues(plan));
    expect(cues).toEqual({ 1: "Obesity", 2: "Diabetes", 3: "Heart Disorders" });
    // Drive lists the folder alphabetically: Diabetes, Heart, Obesity.
    const folder = [{ id: "d", name: "Diabetes clip.mp4" }, { id: "h", name: "heart-disease.mov" }, { id: "o", name: "Obesity.mp4" }];
    expect(matchFolder(folder, [1, 2, 3], cues)).toEqual({ picks: { 1: "o", 2: "d", 3: "h" }, byOrder: false });
  });

  it("reads a clip's slide from its subfolder before the clip's own number", async () => {
    const { matchFolder, slidesOfFile } = await import("@/lib/plan/broll-match");
    expect(slidesOfFile("Slide 1 / 2.mp4")).toEqual([1]);
    expect(slidesOfFile("Slide 1,2,3 / clip.mp4")).toEqual([1, 2, 3]);
    expect(slidesOfFile("Clips / 2.mp4")).toEqual([2]);
    expect(slidesOfFile("IMG_0012.mp4")).toEqual([]);
    const m = matchFolder(
      [
        { id: "a", name: "Slide 1 / 2.mp4" },
        { id: "b", name: "Slide 2 / 1.mp4" },
      ],
      [1, 2],
    );
    expect(m.picks).toEqual({ 1: "a", 2: "b" });
    // A folder for several slides: its clips go to them by topic.
    const shared = [{ id: "x", name: "Slide 1,2,3 / heart.mp4" }, { id: "y", name: "Slide 1,2,3 / obesity.mp4" }, { id: "z", name: "Slide 1,2,3 / diabetes.mp4" }];
    expect(matchFolder(shared, [1, 2, 3], { 1: "Obesity", 2: "Diabetes", 3: "Heart Disorders" }).picks).toEqual({ 1: "y", 2: "z", 3: "x" });
  });

  it("takes a Drive link labelled with its slide, one slide per link", async () => {
    const { slideLinks } = await import("@/lib/plan/broll-match");
    const id = (url: string) => /\/d\/(\w+)/.exec(url)?.[1] ?? null;
    const r = slideLinks(
      [
        { label: "Slide 2", url: "https://drive.google.com/file/d/AAA/view" },
        { label: "Slide 1,2,3", url: "https://drive.google.com/file/d/BBB/view" },
        { label: "Raw file", url: "https://drive.google.com/file/d/CCC/view" },
      ],
      [1, 2, 3],
      id,
    );
    expect(r.picks).toEqual({ 2: "AAA", 1: "BBB" });
  });
});

describe("Drive folder listing marks subfolders", () => {
  it("tells folders from files by their link", async () => {
    const { parseFolderListing } = await import("@/lib/media/drive");
    const html = `<div class="flip-entry" id="entry-F1"><a href="https://drive.google.com/drive/folders/F1"><div class="flip-entry-title">Slide 1</div></a></div>
      <div class="flip-entry" id="entry-V1"><a href="https://drive.google.com/file/d/V1/view?usp=drive_web"><div class="flip-entry-title">clip.mp4</div></a></div>`;
    // In name order.
    expect(parseFolderListing(html)).toEqual([
      { id: "V1", name: "clip.mp4" },
      { id: "F1", name: "Slide 1", folder: true },
    ]);
  });
});
