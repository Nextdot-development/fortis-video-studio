import { describe, expect, it } from "vitest";
import type { Pause } from "@/lib/media/audio";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { MIN_DOCTOR_SHOT, PLATE, PLATE_IN, PLATE_OUT, buildTimeline, coverShortDoctorShots, fillEnds, talkEnd, toOutput } from "@/lib/render/timeline";

const plan = (text: string) => parsePlan(readText(text));
/** Pauses given as [start, end] pairs. */
const P = (...ps: [number, number][]): Pause[] => ps.map(([start, end]) => ({ start, end }));

const inPause = (t: number, pauses: Pause[]) => pauses.some((p) => t >= p.start - 1e-6 && t <= p.end + 1e-6);

describe("cuts land in pauses", () => {
  // Speech 0.4–5.6, 6.3–12.7 (to be cut), 13.2–17.8, then silence.
  const pauses = P([0, 0.4], [5.6, 6.3], [12.7, 13.2], [17.8, 20]);
  const p = plan("0:01-0:05\tHello there\n0:06-0:12\tCut This part\n0:13-0:17\tWelcome back");
  const t = buildTimeline({ plan: p, pauses, duration: 20, format: "short", slidesWithMedia: [] });

  it("keeps the speech, removes the cut row, every edge inside a pause", () => {
    expect(t.segments.length).toBe(2);
    for (const s of t.segments) {
      expect(inPause(s.from, pauses) || s.from === 0).toBe(true);
      expect(inPause(s.to, pauses)).toBe(true);
    }
    expect(t.segments[0].to).toBeGreaterThanOrEqual(5.6);
    expect(t.segments[0].to).toBeLessThanOrEqual(6.3);
    expect(t.segments[1].from).toBeGreaterThanOrEqual(12.7);
    expect(t.segments[1].from).toBeLessThanOrEqual(13.2);
    expect(t.segments[1].to).toBeGreaterThanOrEqual(17.8);
    expect(t.warnings.filter((w) => w.includes("cut"))).toEqual([]);
  });

  it("never ends a segment before the speaker finishes", () => {
    expect(t.segments.at(-1)!.to).toBeGreaterThanOrEqual(17.8);
  });

  it("maps text panels onto the edited timeline", () => {
    expect(t.panels.map((x) => x.text)).toEqual(["Hello there", "Welcome back"]);
    const [a, b] = t.panels;
    expect(a.start).toBeCloseTo(toOutput(t.segments, 0.28), 2);
    // No "dr intro" row and text everywhere: the plate follows the first panel and the next text waits for it.
    expect(t.plate!.start).toBeCloseTo(a.end + 0.1, 2);
    expect(b.start).toBeCloseTo(Math.max(toOutput(t.segments, 13.2) - 0.12, t.plate!.end + 0.05), 1);
    expect(a.end).toBeLessThan(b.start);
  });
});

describe("start and end cues", () => {
  it("starts at the pause before the start cue and ends after the end cue's words", () => {
    // Pre-roll chatter to 2.6, cue word at 4, last words end 63.4.
    const pauses = P([0, 0.2], [2.6, 3.9], [20, 20.4], [63.4, 64.5], [70, 71]);
    const p = plan("Start - 0:04 (What)\n0:04 – 0:05\tWhat Is It?\n1:03 - End (Pressure)");
    const t = buildTimeline({ plan: p, pauses, duration: 71, format: "short", slidesWithMedia: [] });
    expect(t.segments).toEqual([{ from: 3.78, to: 63.52 }]);
  });
});

describe("panels hold until the next pause", () => {
  it("keeps the text up while the speaker is still talking past the planned second", () => {
    // Planned 0:02–0:03 but the sentence runs to 4.4.
    const pauses = P([0, 2.0], [3.05, 3.15], [4.4, 5.0], [9, 10]);
    const t = buildTimeline({ plan: plan("0:02-0:03\tA point\n0:05-0:06\tNext"), pauses, duration: 10, format: "short", slidesWithMedia: [] });
    expect(t.panels[0].end).toBeGreaterThanOrEqual(toOutput(t.segments, 4.4));
  });
});

describe("neighbouring blocks", () => {
  it("never snap onto the same pause or collapse to nothing", () => {
    // One pause near both 0:57 and 0:59; the second block must keep its own time.
    const pauses = P([0, 0.5], [57.8, 58.1], [61.5, 62]);
    // The whole recording is the video (without Start and End lines it would run from the first line to the last).
    const t = buildTimeline({ plan: plan("Start - 0:00\n0:57-0:58\tTake Three Readings\n0:59-1:00\tBring Your Record\n1:02 - End"), pauses, duration: 62, format: "short", slidesWithMedia: [] });
    expect(t.panels.map((p) => p.text)).toEqual(["Take Three Readings", "Bring Your Record"]);
    for (const p of t.panels) expect(p.end - p.start).toBeGreaterThanOrEqual(0.3);
    expect(t.panels[1].start).toBeGreaterThan(t.panels[0].start);
  });
});

describe("script mode keeps only the listed ranges, in time order", () => {
  const pauses = P([0, 0.9], [7.6, 8.1], [13.6, 14.1], [21.5, 30.2], [36.4, 37], [60, 61]);
  const p = plan(`0:30-0:36\n**Later** paragraph that is long enough to be a spoken script line here, and it keeps going a while.\n0:01-0:07 (Intro)\n0:08-0:13\nFirst spoken paragraph that is long enough to be a script line for sure, and then some more words.\n0:14-0:21\nSecond spoken paragraph that is also long enough to be a script line here, with extra words added.`);
  const t = buildTimeline({ plan: p, pauses, duration: 61, format: "long", slidesWithMedia: [] });

  it("joins neighbouring ranges and cuts the unlisted gap", () => {
    expect(p.mode).toBe("script");
    expect(t.segments.length).toBe(2);
    expect(t.segments[0].from).toBeCloseTo(0.78, 2);
    expect(inPause(t.segments[0].to, pauses)).toBe(true);
    expect(t.segments[1].from).toBeGreaterThanOrEqual(21.5);
    expect(t.segments[1].from).toBeLessThanOrEqual(30.2);
  });

  it("puts the long-video name plate on the intro", () => {
    expect(t.plate?.start).toBeCloseTo(0.7, 1);
    expect(t.plate!.end - t.plate!.start).toBeCloseTo(PLATE.long, 1);
  });

  it("keeps keywords on the panel", () => {
    expect(t.panels.at(-1)?.keywords).toEqual(["Later"]);
  });
});

describe("b-roll", () => {
  const pauses = P([0, 0.3], [4.8, 5.2], [9.8, 10.3], [14.8, 15.3], [19.8, 21]);
  const base = "0:01-0:04\tOne\tSlide 1\tSlide 2\n0:05-0:09\tTwo\tSlide 3(0:06 - 0:06)\n0:10-0:14\tThree\tSlide 4\n0:15-0:19\tFour";

  it("splits a block between its slides and keeps each at least 2 seconds", () => {
    const t = buildTimeline({ plan: plan(base), pauses, duration: 21, format: "short", slidesWithMedia: [1, 2, 3, 4] });
    expect(t.brolls.map((b) => b.slide)).toEqual([1, 2, 3, 4]);
    for (const b of t.brolls) expect(b.end - b.start).toBeGreaterThanOrEqual(2 - 0.01);
    for (let i = 1; i < t.brolls.length; i++) expect(t.brolls[i].start).toBeGreaterThanOrEqual(t.brolls[i - 1].end - 1e-6);
  });

  it("skips slides without a file and says so", () => {
    const t = buildTimeline({ plan: plan(base), pauses, duration: 21, format: "short", slidesWithMedia: [4] });
    expect(t.brolls.map((b) => b.slide)).toEqual([4]);
    expect(t.warnings).toContain("No b-roll file for slide 1, 2, 3; skipped.");
  });

  it("places the Short name plate in the first free moment", () => {
    const p = plan("0:01-0:02\tHi\n0:12-0:13\tLater");
    const t = buildTimeline({ plan: p, pauses: P([0, 0.3], [2.5, 2.9], [13.6, 15]), duration: 15, format: "short", slidesWithMedia: [] });
    expect(t.plate!.start).toBeGreaterThanOrEqual(t.panels[0].end);
    expect(t.plate!.end).toBeLessThanOrEqual(t.panels[1].start);
    expect(t.plate!.end - t.plate!.start).toBeCloseTo(PLATE.short, 1);
  });
});

describe("title card", () => {
  it("turns a Center OST block into a title card instead of subtitles", () => {
    const p = plan("0:01-0:07 (Intro)\n0:08-0:13. Center OST: PMOS or PCOS\nAs PMOS Awareness Month is approaching we are taking an initiative to spread awareness.");
    const t = buildTimeline({ plan: p, pauses: P([0, 0.9], [7.6, 8.1], [13.6, 15]), duration: 15, format: "long", slidesWithMedia: [] });
    expect(t.titleCards).toMatchObject([{ text: "PMOS or PCOS" }]);
    expect(t.panels).toEqual([]);
  });
});

describe("Shorts name plate at a 'dr intro' row", () => {
  const p = plan("0:01-0:05\tFirst point\n0:06-0:08\tdr intro\n0:08-0:11\tSimple Tips\n0:12-0:15\tLater point");
  const pauses = P([0, 0.4], [5.6, 6.0], [7.9, 8.1], [11.4, 11.8], [15.5, 20]);

  it("starts at the intro in the samples' place; text that would sit under it waits until it closes", () => {
    const t = buildTimeline({ plan: p, pauses, duration: 20, format: "short", slidesWithMedia: [] });
    expect(t.plate!.start).toBeCloseTo(toOutput(t.segments, 5.88), 1);
    // Still at least 2 s complete, even if it plays faster to make room.
    expect(t.plate!.end - t.plate!.start).toBeGreaterThanOrEqual(PLATE_IN.short * 0.65 + PLATE_OUT.short * 0.65 + 2 - 0.01);
    const tips = t.panels.find((x) => x.text === "Simple Tips")!;
    expect(tips.start).toBeGreaterThanOrEqual(t.plate!.end);
    expect(tips.end - tips.start).toBeGreaterThanOrEqual(1.2 - 0.01);
    for (const x of t.panels) expect(x.start >= t.plate!.end || x.end <= t.plate!.start).toBe(true);
  });

  it("never covers full-screen b-roll", () => {
    const withBroll = plan("0:01-0:05\tFirst point\n0:06-0:08\tdr intro\tSlide 1\n0:08-0:11\tSimple Tips\n0:12-0:15\tLater point");
    const t = buildTimeline({ plan: withBroll, pauses, duration: 30, format: "short", slidesWithMedia: [1] });
    for (const b of t.brolls) expect(b.start >= t.plate!.end || b.end <= t.plate!.start).toBe(true);
  });
});

describe("warnings", () => {
  it("name the cut that had no pause, and stay quiet about text placement", () => {
    // Continuous speech from 0.4 s to 40 s: no pauses anywhere.
    const p = plan("0:01-0:04\tFirst\n0:04-0:06\tSecond\n0:27-0:30\tcut\n0:30-0:33\tLast");
    const t = buildTimeline({ plan: p, pauses: P([0, 0.4]), duration: 40, format: "short", slidesWithMedia: [] });
    const cut = t.warnings.filter((w) => w.startsWith("Cut 0:27–0:30"));
    expect(cut).toHaveLength(2);
    expect(cut[0]).toContain("Listen to it in the Cuts tab");
    expect(t.warnings.some((w) => /0:04|0:01/.test(w))).toBe(false);
  });
});

describe("the sleep Short (30 s, 4 b-roll, dr intro, continuous speech)", () => {
  const doc = [
    "0:01-0:04\tAre You Waking Up Without Feeling Rested?",
    "0:04-0:06\tSleep Problems May Affect Your Morning\tSlide 1",
    "0:06-0:08\tdr intro",
    "0:08-0:11\tSimple Tips To Improve Your Sleep",
    "0:11-0:14\tStart Practising Meditation Daily\tSlide 2",
    "0:14-0:17\tMeditate For 15–20 Minutes Daily",
    "0:17-0:19\tDe-Stress And Practise Mindfulness",
    "0:19-0:21\tEngage Yourself In Relaxing Hobbies\tSlide 3",
    "0:21-0:24\tAvoid Screens Before Bedtime\tSlide 4",
    "0:24-0:27\tStop Screen Use 30 Minutes Before Bed",
    "0:27-0:30\tcut",
    "0:30-0:33\tImprove Your Overall Sleep Quality",
    "Dr Suranjana Basak",
  ].join("\n");
  // Almost no pauses: the doctor talks straight through.
  const t = buildTimeline({ plan: plan(doc), pauses: P([0, 0.3], [33.2, 34]), duration: 34, format: "short", slidesWithMedia: [1, 2, 3, 4] });

  it("keeps every text panel, including the one after the intro", () => {
    expect(t.panels.map((p) => p.text)).toContain("Simple Tips To Improve Your Sleep");
    // The one line the plate has to sit on (there is no free moment long enough) is left out, with a warning:
    // no text shows with the plate.
    expect(t.panels).toHaveLength(9);
    expect(t.warnings.some((w) => w.includes("would be on screen with the name plate"))).toBe(true);
  });

  it("still has a name plate, complete for at least 2 s, never over b-roll", () => {
    expect(t.plate).not.toBeNull();
    const pace = t.plate!.pace ?? 1;
    expect(pace).toBeGreaterThanOrEqual(0.65);
    // Complete plate time = length minus the (paced) opening and closing.
    expect(t.plate!.end - t.plate!.start - (PLATE_IN.short + PLATE_OUT.short) * pace).toBeGreaterThanOrEqual(2 - 0.01);
    for (const b of t.brolls) expect(b.start >= t.plate!.end - 0.01 || b.end <= t.plate!.start + 0.01).toBe(true);
  });
});

describe("Shorts name plate only when nothing else is on screen", () => {
  it("waits for a stretch without text, even after the dr intro row", () => {
    // Text 1–9 s, a stretch with no text 9.6–18 s, text again from 18 s.
    const p = plan("0:01-0:04\tFirst point\n0:04-0:05\tdr intro\n0:05-0:09\tSecond point\n0:18-0:22\tLater point");
    const pauses = P([0, 0.4], [4.0, 4.2], [9.2, 9.6], [17.6, 18.0], [22.4, 26]);
    const t = buildTimeline({ plan: p, pauses, duration: 26, format: "short", slidesWithMedia: [] });
    expect(t.plate).not.toBeNull();
    for (const x of t.panels) expect(x.start >= t.plate!.end || x.end <= t.plate!.start).toBe(true);
    // Text keeps its own times.
    expect(t.panels.find((x) => x.text === "Later point")!.start).toBeGreaterThan(17);
  });
});

describe("Long-video name plate", () => {
  it("shows no subtitles while the plate is up", () => {
    const p = plan("0:00-0:05 (Intro)\nHello, I am the doctor and this is the first line.\n0:05-0:20\nThe second line keeps going for a while.");
    const t = buildTimeline({ plan: p, pauses: P([0, 0.4], [4.8, 5.2], [19.6, 25]), duration: 25, format: "long", slidesWithMedia: [] });
    expect(t.plate).not.toBeNull();
    for (const x of t.panels) expect(x.start >= t.plate!.end || x.end <= t.plate!.start).toBe(true);
  });
});

describe("name plate times set by hand", () => {
  const p = plan("0:01-0:05\tFirst point\n0:06-0:08\tdr intro\n0:08-0:11\tSimple Tips\n0:12-0:15\tLater point");
  const pauses = P([0, 0.4], [5.6, 6.0], [7.9, 8.1], [11.4, 11.8], [15.5, 30]);

  it("shows the plate exactly then, and text waits for it", () => {
    const t = buildTimeline({ plan: p, pauses, duration: 30, format: "short", slidesWithMedia: [], plateAt: { from: 1, to: 7 } });
    expect(t.plate!.start).toBeCloseTo(toOutput(t.segments, 1), 2);
    expect(t.plate!.end).toBeCloseTo(toOutput(t.segments, 7), 2);
    for (const x of t.panels) expect(x.start >= t.plate!.end || x.end <= t.plate!.start).toBe(true);
  });

  it("lengthens a span too short for the plate to open and close", () => {
    const t = buildTimeline({ plan: p, pauses, duration: 30, format: "short", slidesWithMedia: [], plateAt: { from: 2, to: 3 } });
    expect(t.plate!.end - t.plate!.start).toBeGreaterThanOrEqual((PLATE_IN.short + PLATE_OUT.short) * 0.65 + 1 - 0.01);
    expect(t.plate!.pace).toBe(0.65);
  });
});

describe("Shorts with text nearly all the way through", () => {
  it("fits the plate into the longest short gap without text, opening and closing faster", () => {
    // Text everywhere except a 3.4 s gap (11.6–15.0 s) and a 1 s gap.
    const p = plan("0:01-0:05\tFirst point\n0:05-0:08\tdr intro\n0:08-0:11\tSecond point\n0:15-0:19\tThird point\n0:20-0:24\tFourth point");
    const pauses = P([0, 0.4], [4.9, 5.1], [7.9, 8.1], [11.0, 15.0], [19.2, 20.0], [24.2, 30]);
    const t = buildTimeline({ plan: p, pauses, duration: 30, format: "short", slidesWithMedia: [] });
    expect(t.plate).not.toBeNull();
    for (const x of t.panels) expect(x.start >= t.plate!.end || x.end <= t.plate!.start).toBe(true);
    expect(t.plate!.pace).toBeLessThan(0.65);
    expect(t.plate!.pace).toBeGreaterThanOrEqual(0.5);
  });
});

describe("no text while the name plate is on screen", () => {
  // Text packed tightly, and the plate set by hand over several rows: nothing may show with it.
  const p = plan("0:01-0:03\tOne\n0:03-0:05\tTwo\n0:05-0:07\tThree\n0:07-0:09\tFour\n0:09-0:11\tFive\n0:11-0:13\tSix");
  const pauses = P([0, 0.4], [13.5, 20]);
  for (const format of ["short", "long"] as const) {
    it(`${format}: text under the plate is moved, trimmed or left out`, () => {
      const t = buildTimeline({ plan: p, pauses, duration: 20, format, slidesWithMedia: [], plateAt: { from: 2, to: 9 } });
      expect(t.plate).not.toBeNull();
      for (const x of t.panels) expect(x.start >= t.plate!.end - 1e-6 || x.end <= t.plate!.start + 1e-6).toBe(true);
      // Text never overlaps other text either.
      t.panels.forEach((x, i) => i && expect(x.start).toBeGreaterThanOrEqual(t.panels[i - 1].end));
    });
  }
});

describe("short doctor shots between b-rolls", () => {
  it("closes a gap under 1.5 s, half to each b-roll, and leaves longer ones", () => {
    const out = coverShortDoctorShots([
      { slide: 1, start: 2, end: 5 },
      { slide: 2, start: 6, end: 9 },
      { slide: 3, start: 9 + MIN_DOCTOR_SHOT, end: 13 },
    ]);
    expect(out).toEqual([
      { slide: 1, start: 2, end: 5.5 },
      { slide: 2, start: 5.5, end: 9 },
      { slide: 3, start: 10.5, end: 13 },
    ]);
  });

  it("applies when the timeline is built", () => {
    // The first 9 s are the doctor's introduction (the name plate); the two slides come after it with a short gap.
    const p = plan("0:01-0:09\tWelcome\n0:10-0:13\tFirst\tSlide 1\n0:14-0:17\tSecond\tSlide 2");
    const t = buildTimeline({ plan: p, pauses: P([0, 0.4], [13.2, 13.6], [17.5, 25]), duration: 25, format: "long", slidesWithMedia: [1, 2] });
    expect(t.brolls).toHaveLength(2);
    t.brolls.forEach((b, i) => {
      const next = t.brolls[i + 1];
      if (next) expect(next.start - b.end === 0 || next.start - b.end >= MIN_DOCTOR_SHOT).toBe(true);
    });
  });
});

describe("lines of the planning document with no usable end", () => {
  const block = (from: number, text: string, noEnd = false) => ({ from, to: noEnd ? null : from + 3, text, keywords: [], bullets: [], slides: [], titleCard: null, intro: false, ...(noEnd ? { noEnd } : {}) });
  const base = { title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null, start: null, end: null, cuts: [], links: [], problems: [], warnings: [], mode: "table" as const };
  const words = "so the bone graft is placed underneath the implant and then".split(" ").map((t, i) => ({ text: t, start: 28 + i * 0.4, end: 28.3 + i * 0.4 }));

  it("without a transcript: runs to the next line's time (the last line to the end of the recording)", () => {
    const p = fillEnds({ ...base, blocks: [block(20, "First"), block(29, "Bone Graft Is Placed Underneath", true), block(35, "Next"), block(50, "Last", true)] }, null, 60);
    expect(p.blocks.map((b) => [b.from, b.to])).toEqual([[20, 23], [29, 35], [35, 38], [50, 60]]);
  });

  it("every type: from when its words start to when they finish being said", () => {
    const p = fillEnds({ ...base, blocks: [block(29, "Bone Graft Is Placed Underneath", true), block(35, "Next")] }, words, 60);
    // "bone" is said at 28.8, "underneath" ends at 30.7.
    expect(p.blocks[0].from).toBeCloseTo(28.8, 3);
    expect(p.blocks[0].to).toBeCloseTo(30.7, 3);
  });

  it("falls back to the next line when the words are not found", () => {
    const p = fillEnds({ ...base, blocks: [block(29, "Something never said here", true), block(35, "Next")] }, words, 60);
    expect(p.blocks.map((b) => [b.from, b.to])).toEqual([[29, 35], [35, 38]]);
  });
});

describe("where the video starts and ends without Start and End lines", () => {
  const P = (...x: [number, number][]) => x.map(([start, end]) => ({ start, end }));
  it("Shorts: from the first line's time to the last line's end (0:00–0:58), the doctor talking on to 1:05", () => {
    const doc = "0:00-0:03\tMaxillary Sinus Lift Procedure\n0:29\tBone Graft Is Placed Underneath\n0:51-0:58\tSinus Lift Followed By Implant Rehabilitation";
    const t = buildTimeline({ plan: plan(doc), pauses: P([0, 0.3], [58.2, 58.6], [65, 66]), duration: 66, format: "short", slidesWithMedia: [] });
    expect(t.segments.at(-1)!.to).toBeLessThan(59);
    expect(t.segments.at(-1)!.to).toBeGreaterThan(58);
  });
  it("BG cut and long videos: from the first word said to the last", () => {
    const words = "hello this is the talk".split(" ").map((w, i) => ({ text: w, start: 5 + i * 0.5, end: 5.4 + i * 0.5 }));
    const t = buildTimeline({ plan: plan("0:00-0:10\tHello"), pauses: P([0, 1], [7.5, 8], [20, 21]), duration: 21, format: "short", slidesWithMedia: [], words, endsFromWords: true, tidy: false });
    expect(t.segments[0].from).toBeGreaterThan(4);
    expect(t.segments.at(-1)!.to).toBeLessThan(8.5);
  });
});

describe("a Short whose last line gives only its start (Eagle syndrome)", () => {
  const doc = [
    "Timestamp\tOST in English\tSuggested B-roll",
    "00:00\tWhat Is Eagle Syndrome?",
    "00:05\tFeeling Something Stuck in Your Throat?\tslide 1",
    "00:17\tThe Styloid Process Is a Bone Beneath the Ear\tslide 2",
    "00:21\tAn Elongated Styloid Process Can Cause Problems",
    "00:27\tNerve Compression Can Cause Pain\tslide 3",
    "00:33\tEagle Syndrome Can Be Treated\tslide 4",
    "00:40\tSurgery Can Shorten the Elongated Bone\tslide 5",
  ].join("\n");
  /** Sentences said one after another from `at`, 0.35 s a word, 0.5 s between sentences. */
  const say = (at: number, ...sentences: string[]) => {
    const out: { text: string; start: number; end: number }[] = [];
    let t = at;
    for (const s of sentences) {
      for (const w of s.split(" ")) {
        out.push({ text: w, start: t, end: t + 0.3 });
        t += 0.35;
      }
      t += 0.5;
    }
    return out;
  };
  const talk = say(0.3, "Today we will talk about Eagle syndrome.") // up to the last line, kept short here
    .concat(say(40, "Surgery can shorten the elongated bone.", "The styloid process is trimmed through the mouth or the neck.", "Most patients recover within two weeks and the pain in the throat goes away."));
  const p = plan(doc);

  it("keeps the doctor's last point to its end, not 0:40", () => {
    const words = talk.concat(say(talk.at(-1)!.end + 3, "Is that okay?", "Should I do it again?"));
    const end = talkEnd(p, words, 40);
    expect(end).toBeCloseTo(talk.at(-1)!.end, 3);
  });

  it("stops before a second take of the script", () => {
    // The second take says the opening again.
    const words = talk.concat(say(talk.at(-1)!.end + 1.5, "Today we will talk about Eagle syndrome.", "Eagle syndrome is a rare condition."));
    expect(talkEnd(p, words, 40)).toBeCloseTo(talk.at(-1)!.end, 3);
  });

  it("the film runs past 0:40 to the end of that talk", () => {
    const words = talk.concat(say(talk.at(-1)!.end + 3, "Is that okay?", "Should I do it again?"));
    const last = words.at(-1)!.end;
    const pauses = [{ start: 0, end: 0.25 }, { start: talk.at(-1)!.end + 0.05, end: talk.at(-1)!.end + 2.9 }, { start: last + 0.1, end: last + 2 }];
    const t = buildTimeline({ plan: p, pauses, duration: last + 2, format: "short", slidesWithMedia: [], words, tidy: false });
    expect(t.segments.at(-1)!.to).toBeGreaterThan(talk.at(-1)!.end - 0.1);
    expect(t.segments.at(-1)!.to).toBeLessThan(talk.at(-1)!.end + 2.9);
  });
});

describe("the name plate and other text", () => {
  const block = (from: number, to: number, text: string, titleCard: string | null = null) => ({ from, to, text, keywords: [], bullets: [], slides: [], titleCard, intro: false });
  const p = { ...plan(""), blocks: [block(0, 10, "The doctor says hello."), block(10, 16, "", "What is it?"), block(16, 30, "It is a common illness.")] };
  it("a title card or subtitle never shares the screen with a plate placed by hand", () => {
    for (const plateAt of [{ from: 8, to: 14 }, { from: 11, to: 17 }, { from: 12.5, to: 19 }, { from: 9, to: 18 }]) {
      const t = buildTimeline({ plan: p, format: "long", pauses: [], duration: 40, slidesWithMedia: [], plateAt });
      expect(t.titleCards.length + t.panels.length).toBeGreaterThan(0);
      for (const x of [...t.titleCards, ...t.panels]) expect(x.end <= t.plate!.start || x.start >= t.plate!.end).toBe(true);
      if (!t.titleCards.length) expect(t.warnings.join()).toMatch(/title card/);
    }
  });
});
