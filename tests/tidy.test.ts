import { describe, expect, it } from "vitest";
import { applyTidy, findTidyCuts, KEEP_PAUSE, tidyKindOf } from "@/lib/render/tidy";

/** Words from "text@start-end" entries. */
const W = (...xs: string[]) =>
  xs.map((x) => {
    const [text, t] = x.split("@");
    const [start, end] = t.split("-").map(Number);
    return { text, start, end };
  });
const ALL = [{ from: 0, to: 30 }];

describe("findTidyCuts", () => {
  it("shortens a long pause to about 0.35 s", () => {
    const words = W("Hello@0.5-1.0", "there.@1.1-1.5", "Next@3.5-4.0");
    const cuts = findTidyCuts(words, [{ start: 1.55, end: 3.45 }], ALL);
    expect(cuts).toEqual([{ from: 1.75, to: 3.3, kind: "pause", text: "" }]);
    const left = 3.45 - 1.55 - (cuts[0].to - cuts[0].from);
    expect(left).toBeCloseTo(KEEP_PAUSE.after + KEEP_PAUSE.before, 3);
  });

  it("leaves short pauses, and pauses with a quiet word in them", () => {
    const words = W("A@0-0.4", "B@0.9-1.2", "soft@2.0-2.3", "C@3.2-3.5");
    expect(findTidyCuts(words, [{ start: 0.42, end: 0.88 }, { start: 1.25, end: 3.15 }], ALL)).toEqual([]);
  });

  it("does not touch pauses in parts that are already cut", () => {
    expect(findTidyCuts(W("A@0-0.4", "B@3-3.4"), [{ start: 0.45, end: 2.9 }], [{ from: 2.95, to: 10 }])).toEqual([]);
  });

  it("cuts a filler with the silence around it", () => {
    const words = W("The@1.0-1.2", "um,@1.5-1.8", "patient@2.1-2.6");
    const [cut] = findTidyCuts(words, [{ start: 1.25, end: 1.45 }, { start: 1.85, end: 2.05 }], ALL);
    expect(cut.kind).toBe("filler");
    expect(cut.from).toBeGreaterThan(1.2);
    expect(cut.from).toBeLessThan(1.5);
    expect(cut.to).toBeGreaterThan(1.8);
    expect(cut.to).toBeLessThan(2.1);
  });

  it("cuts the first go of a repeated phrase", () => {
    const words = W("He@1.0-1.2", "checks@1.25-1.6", "the@1.65-1.8", "he@2.0-2.2", "checks@2.25-2.6", "the@2.65-2.8", "blood@2.85-3.1");
    const cuts = findTidyCuts(words, [{ start: 1.82, end: 1.98 }], ALL);
    expect(cuts).toHaveLength(1);
    expect(cuts[0]).toMatchObject({ kind: "repeat", text: "He checks the" });
    expect(cuts[0].to).toBeLessThanOrEqual(2.0);
    expect(cuts[0].to).toBeGreaterThan(1.8);
  });

  it("keeps doubled words said on purpose", () => {
    expect(findTidyCuts(W("very@1-1.3", "very@1.4-1.7", "good@1.8-2"), [], ALL)).toEqual([]);
  });

  it("keeps a word that ends one sentence and starts the next", () => {
    // "So obesity causes diabetes. Diabetes and obesity…": cutting the first left "causes Diabetes and obesity".
    const words = W("causes@1.0-1.4", "diabetes.@1.5-2.0", "Diabetes@2.6-3.1", "and@3.2-3.4", "obesity@3.5-4.0");
    expect(findTidyCuts(words, [{ start: 2.05, end: 2.55 }], ALL).filter((c) => c.kind === "repeat")).toEqual([]);
  });

  it("cuts a broken-off word", () => {
    const words = W("hyper-@1.0-1.3", "hypertension@1.5-2.3");
    const [cut] = findTidyCuts(words, [{ start: 1.32, end: 1.48 }], ALL);
    expect(cut).toMatchObject({ kind: "false-start", text: "hyper-" });
  });

  it("finds nothing in clean speech", () => {
    expect(findTidyCuts(W("What@0.3-0.5", "is@0.55-0.7", "white@0.75-1.0", "coat@1.05-1.3"), [], ALL)).toEqual([]);
  });
});

describe("fillers", () => {
  it("leaves a filler fused to both neighbours (its cut would take part of them), and keeps “mm hmm”", () => {
    expect(findTidyCuts(W("the@1.0-1.2", "um@1.2-1.4", "patient@1.4-1.8"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("Mm@1.0-1.2", "hmm.@1.3-1.5", "Yes@2.0-2.3"), [], ALL)).toEqual([]);
    // With silence on one side it goes.
    expect(findTidyCuts(W("the@1.0-1.2", "um@1.3-1.5", "patient@1.5-1.9"), [{ start: 1.21, end: 1.29 }], ALL).map((c) => c.kind)).toEqual(["filler"]);
  });

  it("cuts like, so, you know, basically, actually, kind of only when asked, single words only next to a comma", () => {
    const words = W("So,@1.0-1.2", "the@1.4-1.5", "pain@1.55-1.9", "was,@2.0-2.3", "you@2.4-2.5", "know,@2.5-2.7", "kind@2.9-3.0", "of@3.0-3.1", "sharp@3.15-3.5", "so@3.6-3.7", "we@3.75-3.9", "came.@3.95-4.3");
    expect(findTidyCuts(words, [], ALL)).toEqual([]);
    const cut = findTidyCuts(words, [], ALL, { extraFillers: true }).map((c) => c.text);
    // "you know," and "kind of" sit next to each other: one cut.
    expect(cut).toEqual(["So,", "you know, kind of"]);
  });

  it("finds an “um” whisper left out of the transcript: a short sound with silence either side", () => {
    const [cut] = findTidyCuts(W("The@0.5-1.0", "patient@2.5-3.0"), [{ start: 1.02, end: 1.6 }, { start: 1.9, end: 2.48 }], ALL);
    expect(cut).toMatchObject({ kind: "filler", text: "(sound)" });
    expect(cut.from).toBeGreaterThan(1.0);
    expect(cut.from).toBeLessThan(1.6);
    expect(cut.to).toBeGreaterThan(1.9);
    expect(cut.to).toBeLessThan(2.5);
  });
});

describe("numbers", () => {
  it("cut only the exact same number said twice by mistake", () => {
    // "About 20 20 percent": the first 20 goes.
    expect(findTidyCuts(W("About@1.0-1.3", "20@1.35-1.6", "20@1.7-1.95", "percent@2.0-2.4"), [], ALL).map((c) => c.text)).toEqual(["20"]);
    // Different numbers, or the same with a pause or a comma, stay.
    expect(findTidyCuts(W("About@1.0-1.3", "20@1.35-1.6", "25@1.7-1.95", "percent@2.0-2.4"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("About@1.0-1.3", "20,@1.35-1.6", "20@1.7-1.95", "percent@2.0-2.4"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("About@1.0-1.3", "20@1.35-1.6", "20@2.0-2.25", "percent@2.3-2.7"), [], ALL)).toEqual([]);
  });

  it("never cut a number in a run of numbers: phone numbers, digits read out", () => {
    expect(findTidyCuts(W("Call@1.0-1.3", "022@1.35-1.8", "4111@1.85-2.4", "4111.@2.45-3.0"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("two@1-1.3", "two@1.4-1.7", "zero@1.75-2.1"), [], ALL)).toEqual([]);
  });

  it("never cut a corrected number with a restart or a retake, only an exact repeat", () => {
    // "It takes 5… It takes 10 days": the fragment had a different number, so both stay for the editor.
    const corrected = W("It@1.0-1.2", "takes@1.25-1.6", "5@1.65-1.9", "It@2.3-2.5", "takes@2.55-2.9", "10@2.95-3.2", "days.@3.25-3.6");
    expect(findTidyCuts(corrected, [], ALL)).toEqual([]);
    // "He has 3… He has 3 children.": the same number again, so the fragment goes.
    const same = W("He@1.0-1.2", "has@1.25-1.5", "3@1.55-1.8", "He@2.2-2.4", "has@2.45-2.7", "3@2.75-3.0", "children.@3.05-3.6");
    expect(findTidyCuts(same, [], ALL).map((c) => c.text)).toEqual(["He has 3"]);
    // A retake whose sentence had another number: only the cue goes.
    const retake = W("It@1.0-1.2", "takes@1.25-1.6", "5@1.65-1.9", "days.@1.95-2.3", "Scratch@2.8-3.1", "that.@3.15-3.4", "It@3.9-4.1", "takes@4.15-4.5", "10@4.55-4.8", "days.@4.85-5.2");
    expect(findTidyCuts(retake, [], ALL).map((c) => c.text)).toEqual(["Scratch that."]);
  });
});

describe("stutters, retakes and restarts", () => {
  it("cuts a word said twice straight away, not with a pause, a comma or on purpose", () => {
    expect(findTidyCuts(W("we@1.0-1.2", "we@1.3-1.5", "built@1.55-1.9"), [], ALL).map((c) => c.text)).toEqual(["we"]);
    expect(findTidyCuts(W("we@1.0-1.2", "we@1.5-1.7", "built@1.75-2.0"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("we,@1.0-1.2", "we@1.3-1.5", "built@1.55-1.9"), [], ALL)).toEqual([]);
    for (const word of ["is", "yeah", "well", "really"]) expect(findTidyCuts(W(`${word}@1.0-1.2`, `${word}@1.25-1.45`, "fine@1.5-1.8"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("it's@1.0-1.2", "the@1.25-1.4", "it's@1.5-1.7", "the@1.75-1.9", "heart@1.95-2.3"), [], ALL).map((c) => c.text)).toEqual(["it's the"]);
  });

  it("cuts a retake cue, and the sentence before it when the next one says it again", () => {
    const again = W("The@1.0-1.2", "heart@1.25-1.5", "pumps@1.55-1.9", "slow.@1.95-2.3", "Scratch@2.8-3.1", "that.@3.15-3.4", "The@3.9-4.1", "heart@4.15-4.4", "pumps@4.45-4.8", "blood.@4.85-5.2");
    const [cut] = findTidyCuts(again, [], ALL);
    expect(cut).toMatchObject({ kind: "false-start", text: "The heart pumps slow. Scratch that." });
    expect(cut.to).toBeLessThanOrEqual(3.9);
    // A cue with a different sentence after it: only the cue goes.
    const other = W("It@1.0-1.2", "helps@1.25-1.6", "a@1.65-1.7", "lot.@1.75-2.0", "Take@2.5-2.7", "two.@2.75-3.0", "We@3.5-3.7", "went@3.75-4.0", "home.@4.05-4.4");
    expect(findTidyCuts(other, [], ALL).map((c) => c.text)).toEqual(["Take two."]);
  });

  it("cuts an unfinished fragment the speaker starts again, but not a sentence going on", () => {
    const restart = W("He@1.0-1.2", "checks@1.25-1.6", "the@1.65-1.8", "He@2.2-2.4", "checks@2.45-2.8", "the@2.85-3.0", "blood@3.05-3.3", "pressure.@3.35-3.9");
    expect(findTidyCuts(restart, [], ALL).map((c) => [c.kind, c.text])).toEqual([["repeat", "He checks the"]]);
    // No hesitation and no full stop: one sentence ("the heart pumps blood and the heart rests"), nothing is cut.
    const runOn = W("The@1.0-1.2", "heart@1.25-1.5", "pumps@1.55-1.8", "blood@1.85-2.1", "and@2.15-2.3", "the@2.32-2.4", "heart@2.45-2.7", "rests.@2.75-3.1");
    expect(findTidyCuts(runOn, [], ALL)).toEqual([]);
  });

  it("never cuts two finished sentences that open alike: they are listed for the editor", async () => {
    const { possibleRetakes } = await import("@/lib/render/tidy");
    const words = W("It@1.0-1.2", "was@1.25-1.4", "great.@1.45-1.8", "It@2.2-2.4", "was@2.45-2.6", "fun.@2.65-3.0");
    expect(findTidyCuts(words, [], ALL)).toEqual([]);
    expect(possibleRetakes(words, ALL)).toEqual([{ at: 1, first: "It was great.", second: "It was fun." }]);
  });
});

describe("applyTidy and tidyKindOf", () => {
  it("takes the cuts out and names them again from the words", () => {
    const words = W("The@1.0-1.2", "the@1.4-1.6", "um@2.0-2.2", "patient@2.5-3.0", "came.@3.1-3.4", "Next@5-5.4");
    const pauses = [{ start: 1.25, end: 1.35 }, { start: 1.65, end: 1.95 }, { start: 2.25, end: 2.45 }, { start: 3.45, end: 4.95 }];
    const cuts = findTidyCuts(words, pauses, ALL);
    expect(cuts.map((c) => c.kind)).toEqual(["repeat", "filler", "pause"]);
    const segments = applyTidy(ALL, cuts);
    expect(segments).toHaveLength(4);
    for (const c of cuts) expect(tidyKindOf(c, words)).toBe(c.kind);
    // A planned cut of real speech is not a tidy cut.
    expect(tidyKindOf({ from: 2.4, to: 3.45 }, words)).toBeNull();
  });
});

describe("settleWords", () => {
  it("moves a word timed inside a pause to where speech resumes", async () => {
    const { settleWords } = await import("@/lib/render/tidy");
    // Shorts 2: whisper put "What" at 2.70 s, inside the silence that lasts until 3.84 s.
    const words = W("What@2.7-2.75", "is@4.08-4.13");
    expect(settleWords(words, [{ start: 2.51, end: 3.84 }])).toEqual(W("What@3.84-3.89", "is@4.08-4.13"));
    // A word on the edge of a pause stays.
    expect(settleWords(W("So@1.0-1.4"), [{ start: 1.3, end: 2 }])).toEqual(W("So@1.0-1.4"));
  });
});

describe("settleWords at the end of a take", () => {
  it("leaves the last word where whisper put it", async () => {
    const { settleWords } = await import("@/lib/render/tidy");
    expect(settleWords(W("pressure.@62.9-63.0"), [{ start: 62.89, end: 66.13 }])).toEqual(W("pressure.@62.9-63.0"));
  });
});

describe("settleWords with an early start", () => {
  it("starts a word that begins in a silence when the silence ends", async () => {
    const { settleWords } = await import("@/lib/render/tidy");
    // Shorts 2, transcribed again: "What" 2.70–4.00 with the silence lasting until 3.84 s.
    expect(settleWords(W("What@2.7-4.0", "is@4.08-4.13"), [{ start: 2.51, end: 3.84 }])[0]).toEqual({ text: "What", start: 3.84, end: 4 });
  });
});

// "Stroke Can Change Your Life In Minutes" (2026-12-22): "vision problem, er, then er, any er, facial droop" was cut into
// 0.3 s scraps and the voice sounded broken.
it("leaves a word with the fillers round it rather than on its own", async () => {
  const { findTidyCuts, applyTidy, ISLAND } = await import("@/lib/render/tidy");
  const w = (text: string, start: number, end: number) => ({ text, start, end });
  const words = [w("vision", 35.45, 35.67), w("problem,", 35.75, 36.05), w("er,", 36.84, 36.96), w("then", 36.96, 37.17), w("er,", 37.32, 37.43), w("any", 37.54, 37.75), w("er,", 38.0, 38.05), w("facial", 38.08, 38.37), w("droop.", 38.58, 39.0)];
  const kept = applyTidy([{ from: 35, to: 40 }], findTidyCuts(words, [{ start: 36.13, end: 36.63 }], [{ from: 35, to: 40 }]));
  expect(Math.min(...kept.map((s) => s.to - s.from))).toBeGreaterThanOrEqual(ISLAND);
  // A filler with plenty of speech either side still goes.
  const apart = [w("the", 1, 1.2), w("heart", 1.3, 1.7), w("is", 1.8, 1.9), w("um,", 2.4, 2.7), w("a", 3.2, 3.3), w("muscle", 3.4, 3.8), w("that", 3.9, 4.1), w("pumps.", 4.2, 4.6)];
  expect(findTidyCuts(apart, [], [{ from: 0, to: 5 }]).some((c) => c.kind === "filler")).toBe(true);
});
