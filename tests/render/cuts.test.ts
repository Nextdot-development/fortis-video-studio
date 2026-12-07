import { describe, expect, it } from "vitest";
import { cutsOf, restore } from "@/lib/render/cuts";

describe("cuts tab", () => {
  const segments = [{ from: 3.7, to: 5.9 }, { from: 12.8, to: 20.1 }, { from: 25, to: 40 }];

  it("lists the trims and every gap as cuts", () => {
    expect(cutsOf(segments, 45)).toEqual([
      { from: 0, to: 3.7, label: "Before the start" },
      { from: 5.9, to: 12.8, label: "Cut" },
      { from: 20.1, to: 25, label: "Cut" },
      { from: 40, to: 45, label: "After the end" },
    ]);
  });

  it("puts a restored cut back and joins the neighbours", () => {
    const cuts = cutsOf(segments, 45);
    expect(restore(segments, [cuts[1]])).toEqual([{ from: 3.7, to: 20.1 }, { from: 25, to: 40 }]);
    expect(restore(segments, [cuts[0], cuts[3]])).toEqual([{ from: 0, to: 5.9 }, { from: 12.8, to: 20.1 }, { from: 25, to: 45 }]);
  });
});
