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

  it("keeps doubled words said on purpose, and numbers", () => {
    expect(findTidyCuts(W("very@1-1.3", "very@1.4-1.7", "good@1.8-2"), [], ALL)).toEqual([]);
    expect(findTidyCuts(W("two@1-1.3", "two@1.4-1.7"), [], ALL).filter((c) => c.kind === "repeat")).toEqual([]);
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
