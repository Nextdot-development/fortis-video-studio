import { describe, expect, it } from "vitest";
import { parsePlan } from "@/lib/plan";
import { readText } from "@/lib/plan/read-text";
import { listedItems, spokenSlots, SPOKEN_MIN } from "@/lib/render/spoken-brolls";
import { buildTimeline, toOutput } from "@/lib/render/timeline";

/** A transcript: each word 0.5 s apart from `at`. */
const say = (text: string, at: number, step = 0.5) => text.split(" ").map((t, i) => ({ text: t, start: at + i * step, end: at + i * step + step * 0.8 }));

const ROW = "Today, I am going to talk about three very important disorders: Obesity, Diabetes, and Heart Disorders.";

describe("b-roll timed to when the doctor says it", () => {
  it("reads the things a row lists", () => {
    expect(listedItems(ROW)).toEqual(["Obesity", "Diabetes", "Heart Disorders"]);
    expect(listedItems("Sleep, stress & diet")).toEqual(["Sleep", "stress", "diet"]);
  });

  it("shows each slide when its disorder is said (Slide 1,2,3 with no times)", () => {
    const plan = parsePlan(readText(`0:08-0:13 Slide 1,2,3\n${ROW}`));
    // Spoken a second later than planned; "Obesity" at 13.5, "Diabetes" at 14.0, "Heart" at 15.0.
    const words = say("Today I am going to talk about three very important disorders Obesity Diabetes and Heart Disorders", 9, 0.5);
    const slots = spokenSlots(plan, words);
    const at = (w: string) => words.find((x) => x.text === w)!.start;
    expect(slots.get(1)).toMatchObject({ cue: "Obesity" });
    expect(slots.get(2)).toMatchObject({ cue: "Diabetes" });
    expect(slots.get(3)).toMatchObject({ cue: "Heart Disorders" });
    expect(slots.get(1)!.from).toBeCloseTo(at("Obesity") - 0.15, 2);
    // In order, never shorter than SPOKEN_MIN: Diabetes is said 0.5 s after Obesity, so its slide waits a little.
    expect(slots.get(2)!.from).toBeCloseTo(slots.get(1)!.from + SPOKEN_MIN, 2);
    expect(slots.get(3)!.from).toBeGreaterThanOrEqual(at("Heart") - 0.15 - 1e-6);
    expect(slots.get(1)!.to).toBe(slots.get(2)!.from);
  });

  it("uses a slide's label as its cue, and leaves times from the planning document alone", () => {
    const plan = parsePlan(readText("0:02-0:10\tWe check sugar with a glucose meter at home\tSlide 4 (glucose meter)\n0:12-0:16\tLater\tSlide 5 0:12-0:14"));
    const words = say("We check sugar with a glucose meter at home", 2.4);
    const slots = spokenSlots(plan, words);
    expect(slots.get(4)).toMatchObject({ cue: "glucose meter" });
    expect(slots.get(4)!.from).toBeCloseTo(words.find((w) => w.text === "glucose")!.start - 0.15, 2);
    expect(slots.has(5)).toBe(false);
  });

  it("keeps the planning document's order when a slide's word is only said in the next row", () => {
    // Slide 1 is about diabetes, but "diabetes" is first said in the next row, right after "heart" (slide 2's word).
    const plan = parsePlan(readText("0:02-0:06\tSugar levels matter a lot\tSlide 1 (diabetes)\n0:08-0:12\tHeart and diabetes go together\tSlide 2 (heart)"));
    const words = [...say("Sugar levels matter a lot", 2), ...say("Heart and diabetes go together", 6.2)];
    const slots = spokenSlots(plan, words);
    expect(slots.get(2)!.from).toBeGreaterThanOrEqual(slots.get(1)!.from + SPOKEN_MIN - 1e-6);
    // Slide 1's word was not heard in its own row, so it is not said to be timed to it.
    expect(slots.get(1)!.cue).toBeNull();
    // The name plate is set after both, so neither gives way to it.
    const t = buildTimeline({
      plan, pauses: [{ start: 0, end: 1.8 }, { start: 22.5, end: 24 }], duration: 24, format: "short", slidesWithMedia: [1, 2], words, plateAt: { from: 14, to: 20 },
    });
    expect(t.brolls.map((b) => b.slide)).toEqual([1, 2]);
  });

  it("without a transcript, keeps the planning document's row times", () => {
    expect(spokenSlots(parsePlan(readText(`0:08-0:13 Slide 1,2,3\n${ROW}`)), null).size).toBe(0);
  });

  it("puts the b-roll in the film at those moments", () => {
    const plan = parsePlan(readText(`0:08-0:13 Slide 1,2,3\n${ROW}\n0:20-0:28\nNext point here`));
    // The doctor talks until the pause at 28.5 s (the transcript and the pauses agree, as in a real recording).
    const words = [...say("Today I am going to talk about three very important disorders Obesity Diabetes and Heart Disorders", 9, 0.5), ...say("Next point here and a little more about it now", 20, 0.8)];
    const t = buildTimeline({ plan, pauses: [{ start: 0, end: 7.9 }, { start: 28.5, end: 32 }], duration: 32, format: "long", slidesWithMedia: [1, 2, 3], words });
    const one = t.brolls.find((b) => b.slide === 1)!;
    expect(one.cue).toBe("Obesity");
    const said = toOutput(t.segments, words.find((w) => w.text === "Obesity")!.start);
    expect(Math.abs(one.start - said)).toBeLessThan(0.5);
    expect(t.brolls.map((b) => b.slide)).toEqual([1, 2, 3]);
  });
});
