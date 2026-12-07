import { describe, expect, it } from "vitest";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { brollGeometry, dragBroll } from "@/lib/render/broll-frame";
import { DEFAULT_BROLL_FRAME } from "@/lib/render/settings";
import { buildTimeline, toOutput, toRaw } from "@/lib/render/timeline";

const W = 1080, H = 1920;

describe("dragging b-roll", () => {
  it("moves an inset box with the pointer, kept inside the film", () => {
    const inset = { ...DEFAULT_BROLL_FRAME, scale: 0.5 };
    expect(dragBroll(inset, "box", 108, -192, W, H, 1920, 1080)).toMatchObject({ x: 0.6, y: 0.4 });
    expect(dragBroll(inset, "box", 5000, 5000, W, H, 1920, 1080)).toMatchObject({ x: 0.75, y: 0.75 });
    // Full screen has nowhere to move.
    expect(dragBroll(DEFAULT_BROLL_FRAME, "box", 100, 100, W, H, 1920, 1080)).toEqual(DEFAULT_BROLL_FRAME);
  });

  it("pans the picture so it follows the pointer, as far as the clip reaches", () => {
    // A landscape clip in a portrait film: lots of room across, none down.
    const before = brollGeometry(DEFAULT_BROLL_FRAME, W, H, 1920, 1080);
    const f = dragBroll(DEFAULT_BROLL_FRAME, "picture", 200, 300, W, H, 1920, 1080);
    const after = brollGeometry(f, W, H, 1920, 1080);
    expect(after.media.left - before.media.left).toBeCloseTo(200, 0);
    expect(f.focusY).toBe(DEFAULT_BROLL_FRAME.focusY);
    const far = brollGeometry(dragBroll(DEFAULT_BROLL_FRAME, "picture", 99999, 0, W, H, 1920, 1080), W, H, 1920, 1080);
    expect(far.media.left).toBeCloseTo(0, 0);
  });
});

describe("b-roll times set by hand", () => {
  const p = parsePlan(readText("0:01-0:04\tFirst\tSlide 1\n0:05-0:09\tSecond\n0:10-0:14\tThird\tSlide 2\n0:15-0:19\tFourth"));
  const pauses = [{ start: 0, end: 0.4 }, { start: 19.5, end: 22 }];

  it("shows the b-roll exactly then, and keeps the planned one clear of it", () => {
    // After the name plate (which b-roll never covers).
    const t = buildTimeline({ plan: p, pauses, duration: 22, format: "long", slidesWithMedia: [1, 2], brollAt: { 1: { from: 9, to: 12 } } });
    const one = t.brolls.find((b) => b.slide === 1)!;
    expect(one.start).toBeCloseTo(toOutput(t.segments, 9), 2);
    expect(one.end).toBeCloseTo(toOutput(t.segments, 12), 2);
    expect(one.byHand).toBe(true);
    const two = t.brolls.find((b) => b.slide === 2)!;
    expect(two.start).toBeGreaterThanOrEqual(one.end - 1e-6);
  });

  it("toRaw turns film times back into recording times", () => {
    const segments = [{ from: 1, to: 5 }, { from: 8, to: 12 }];
    for (const raw of [1, 3, 5, 8.5, 12]) expect(toRaw(segments, toOutput(segments, raw))).toBeCloseTo(raw === 5 ? 5 : raw, 6);
  });
});

describe("several slides on one row", () => {
  it("reads 'Slide 1,2,3' and shows them one after another inside the row's time", async () => {
    const { expandSlideLists } = await import("@/lib/plan/parse");
    expect(expandSlideLists("Slide 1,2,3")).toBe("Slide 1, Slide 2, Slide 3");
    expect(expandSlideLists("Slides 2-4")).toBe("Slide 2, Slide 3, Slide 4");
    expect(expandSlideLists("B-roll slide 1 & 2")).toBe("Slide 1, Slide 2");
    // A time is not a list of slides.
    expect(expandSlideLists("Slide 1 0:05-0:08")).toBe("Slide 1 0:05-0:08");
    const p = parsePlan(readText("0:08-0:13 Slide 1,2,3\nToday, I am going to talk about three very important disorders: Obesity, Diabetes, and\nHeart Disorders."));
    expect(p.blocks[0].slides.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(p.blocks[0].text).not.toContain("Slide");
    // A short row (3 s for 3 slides): each gets its share, all inside the row.
    const q = parsePlan(readText("0:01-0:04\tFirst\tSlide 1,2,3\n0:10-0:14\tNext\n0:20-0:28\tLater"));
    // The name plate is set later in the film, so it does not take the b-roll's place.
    const t = buildTimeline({
      plan: q, pauses: [{ start: 0, end: 0.4 }, { start: 3.9, end: 4.3 }, { start: 29.5, end: 31 }], duration: 31, format: "long", slidesWithMedia: [1, 2, 3],
      plateAt: { from: 20, to: 27 },
    });
    expect(t.brolls.map((b) => b.slide)).toEqual([1, 2, 3]);
    for (let i = 1; i < 3; i++) expect(t.brolls[i].start).toBeGreaterThanOrEqual(t.brolls[i - 1].end - 1e-6);
    expect(t.brolls[2].end - t.brolls[0].start).toBeLessThan(4.6);
  });
});

describe("the doctor is on screen while the name plate shows", () => {
  const free = (t: ReturnType<typeof buildTimeline>) => {
    expect(t.plate).not.toBeNull();
    for (const b of t.brolls) expect(b.end <= t.plate!.start + 1e-6 || b.start >= t.plate!.end - 1e-6).toBe(true);
  };

  it("long video: b-roll planned over the intro gives way to the plate when there is no other room", () => {
    const p = parsePlan(readText("0:00-0:06\tWelcome\tSlide 1\n0:06-0:12\tMore\tSlide 2\n0:12-0:16\tEnd"));
    const t = buildTimeline({ plan: p, pauses: [{ start: 0, end: 0.2 }, { start: 16, end: 18 }], duration: 18, format: "long", slidesWithMedia: [1, 2] });
    free(t);
    expect(t.warnings.some((w) => /name plate shows/.test(w))).toBe(true);
  });

  it("long video: the plate moves past b-roll planned at the start, so both are kept", () => {
    // "Slide 1,2,3" at 0:08–0:13, the first row of the recording (the slides would otherwise all be left out).
    const p = parsePlan(
      readText(
        "0:08-0:13 Slide 1,2,3\nToday, I am going to talk about three very important disorders: Obesity, Diabetes, and Heart Disorders.\n0:14-0:19\nYou may feel that these are three independent or unrelated disorders.\n0:20-0:22\nBut you would be surprised to know that these three disorders are linked",
      ),
    );
    const t = buildTimeline({ plan: p, pauses: [{ start: 0, end: 7.9 }, { start: 22.5, end: 30 }], duration: 30, format: "long", slidesWithMedia: [1, 2, 3], brollLength: { 1: 11, 2: 10.3, 3: 9 } });
    free(t);
    expect(t.brolls.map((b) => b.slide)).toEqual([1, 2, 3]);
    expect(t.plate!.start).toBeGreaterThanOrEqual(t.brolls[2].end);
    expect(t.warnings.filter((w) => /b-roll/.test(w))).toEqual([]);
  });

  it("Short with the plate set by hand over b-roll set by hand: the b-roll is shortened", () => {
    const p = parsePlan(readText("0:01-0:05\tOne\tSlide 1\n0:05-0:15\tTwo\n0:15-0:19\tThree"));
    const t = buildTimeline({
      plan: p, pauses: [{ start: 0, end: 0.3 }, { start: 19.5, end: 21 }], duration: 21, format: "short", slidesWithMedia: [1],
      plateAt: { from: 6, to: 12 }, brollAt: { 1: { from: 3, to: 9 } },
    });
    free(t);
    const b = t.brolls.find((x) => x.slide === 1)!;
    expect(b.end).toBeLessThanOrEqual(t.plate!.start);
    expect(b.end - b.start).toBeGreaterThanOrEqual(1);
  });
});

describe("no b-roll is repeated", () => {
  it("shows a slide named in two rows once, and never longer than its clip", () => {
    const p = parsePlan(readText("0:01-0:09\tIntro\n0:10-0:16\tFirst\tSlide 1\n0:17-0:20\tAgain\tSlide 1\n0:21-0:27\tSecond\tSlide 2"));
    const t = buildTimeline({
      plan: p, pauses: [{ start: 0, end: 0.3 }, { start: 16.3, end: 16.7 }, { start: 27.5, end: 30 }], duration: 30, format: "long", slidesWithMedia: [1, 2],
      brollLength: { 1: 2.5 },
    });
    expect(t.brolls.filter((b) => b.slide === 1)).toHaveLength(1);
    const one = t.brolls.find((b) => b.slide === 1)!;
    expect(one.end - one.start).toBeLessThanOrEqual(2.5 + 1e-6);
  });

  it("does not stretch a short clip to close a gap", async () => {
    const { coverShortDoctorShots } = await import("@/lib/render/timeline");
    const out = coverShortDoctorShots([{ slide: 1, start: 0, end: 2 }, { slide: 2, start: 3, end: 5 }], { 1: 2, 2: 2 });
    expect(out).toEqual([{ slide: 1, start: 0, end: 2 }, { slide: 2, start: 3, end: 5 }]);
    const roomy = coverShortDoctorShots([{ slide: 1, start: 0, end: 2 }, { slide: 2, start: 3, end: 5 }], { 1: 2, 2: 6 });
    expect(roomy[0].end).toBe(roomy[1].start);
    expect(roomy[0].end - roomy[0].start).toBeLessThanOrEqual(2);
  });

  it("uses a file chosen for two slides only once", async () => {
    const { distinctBrolls } = await import("@/lib/render");
    const b = (slide: number, url: string | null, name: string) => ({ slide, path: `/x/${slide}`, source_url: url, original_name: name, duration: 4 });
    const kept = distinctBrolls([b(2, "https://drive.google.com/file/d/A/view", "a.mp4"), b(1, "https://drive.google.com/file/d/A/view", "a.mp4"), b(3, null, "c.mp4")]);
    expect(kept.map((x) => x.slide)).toEqual([1, 3]);
  });
});

describe("autosave compares values, not key order", () => {
  it("treats { from, to } and { to, from } as the same", async () => {
    const { stableKey } = await import("@/hooks/use-autosave");
    expect(stableKey({ scale: 1, at: { from: 20, to: 24 } })).toBe(stableKey({ at: { to: 24, from: 20 }, scale: 1 }));
    expect(stableKey({ at: { from: 20, to: 24 } })).not.toBe(stableKey({ at: { from: 20, to: 25 } }));
    expect(stableKey([3, 1])).not.toBe(stableKey([1, 3]));
  });
});
