import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWhisper, type Word } from "@/lib/media/transcribe";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { alignStart } from "@/lib/render/align";
import { buildTimeline, toOutput } from "@/lib/render/timeline";

// The first three sentences of the Shorts 2 recording, as whisper.cpp wrote them (with DTW word times).
const words = parseWhisper(JSON.parse(readFileSync("tests/fixtures/whisper-shorts2.json", "utf8")));

describe("whisper.cpp output", () => {
  it("joins tokens into words and keeps punctuation with them", () => {
    expect(words.slice(0, 5).map((w) => w.text)).toEqual(["What", "is", "white", "coat", "hypertension?"]);
    expect(words.map((w) => w.text)).toContain("I'll");
  });

  it("gives each word a start and end in order", () => {
    for (let i = 1; i < words.length; i++) {
      expect(words[i].start).toBeGreaterThanOrEqual(words[i - 1].start);
      expect(words[i].end).toBeGreaterThan(words[i].start);
    }
    const tell = words.find((w) => w.text === "tell")!;
    expect(tell.start).toBeCloseTo(5.96, 1);
  });
});

describe("panels lined up with the spoken words", () => {
  it("finds when a heading's words are said, near its planned time", () => {
    const at = alignStart(words, "I'll Tell You A Funny Incident", 4);
    expect(at).not.toBeNull();
    expect(at!).toBeCloseTo(words.find((w) => w.text === "I'll")!.start, 2);
  });

  it("leaves a heading whose words are not said at its planned time", () => {
    expect(alignStart(words, "Know Your Numbers", 4)).toBeNull();
  });

  it("does not look further than a few seconds away", () => {
    expect(alignStart(words, "I'll Tell You A Funny Incident", 30)).toBeNull();
  });

  const w: Word[] = [
    { text: "Blood", start: 6.2, end: 6.5 },
    { text: "pressure", start: 6.5, end: 7 },
    { text: "turned", start: 7, end: 7.3 },
    { text: "out", start: 7.3, end: 7.5 },
  ];
  const pauses = [
    { start: 0, end: 0.4 },
    { start: 5.9, end: 6.15 },
    { start: 10.2, end: 14 },
  ];

  it("starts a subtitle typed a second late when its words are said", () => {
    const p = parsePlan(
      readText(
        "0:01-0:05\nHello and welcome to this short talk about the heart, and about how to look after it every day.\n0:07-0:10\nBlood pressure turned out to be very high that day, so we checked it again at home the next morning.",
      ),
    );
    expect(p.mode).toBe("script");
    // The name plate is set over the first subtitle, away from the one being checked.
    const base = { plan: p, pauses, duration: 14, format: "long" as const, slidesWithMedia: [], plateAt: { from: 0.3, to: 4.5 } };
    const said = (t: ReturnType<typeof buildTimeline>) => t.panels.find((x) => x.text.startsWith("Blood"))!.start;
    const plain = buildTimeline(base);
    const aligned = buildTimeline({ ...base, words: w });
    expect(said(aligned)).toBeLessThan(said(plain));
    expect(said(aligned)).toBeLessThanOrEqual(toOutput(aligned.segments, 6.2) + 0.01);
  });

  it("moves a Shorts heading to where its point is made, at most 2.5 s earlier (2026-12-11)", () => {
    const p = parsePlan(readText("0:01-0:05\tFirst point\n0:07-0:10\tBlood Pressure Reading"));
    const base = { plan: p, pauses, duration: 14, format: "short" as const, slidesWithMedia: [], plateAt: { from: 10.3, to: 14 } };
    const at = (t: ReturnType<typeof buildTimeline>) => t.panels.find((x) => x.text.startsWith("Blood"))!.start;
    const aligned = buildTimeline({ ...base, words: w });
    // "Blood pressure" is said from 6.2 s (after the breath at 5.9), planned at 0:07: it starts in that breath.
    expect(at(aligned)).toBeGreaterThanOrEqual(toOutput(aligned.segments, 5.9) - 0.01);
    expect(at(aligned)).toBeLessThanOrEqual(toOutput(aligned.segments, 6.2) + 0.01);
    // At its planned time it would sit under the name plate and be left out; where its point is made, it shows.
    expect(buildTimeline(base).panels.some((x) => x.text.startsWith("Blood"))).toBe(false);
    // Switched off: where it was planned.
    expect(buildTimeline({ ...base, words: w, alignHeadings: false }).panels).toEqual(buildTimeline(base).panels);
  });
});
