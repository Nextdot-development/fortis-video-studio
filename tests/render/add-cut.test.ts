import { describe, expect, it } from "vitest";
import { cutOut, retime, snapEdge } from "@/lib/render/cuts";

const pauses = [
  { start: 4.8, end: 5.3 },
  { start: 9.9, end: 10.4 },
];

describe("cuts added by hand", () => {
  it("moves each edge into the nearest pause, a little inside it", () => {
    expect(snapEdge(5.1, pauses)).toEqual({ at: 5.1, snapped: true });
    expect(snapEdge(4.5, pauses)).toEqual({ at: 4.85, snapped: true });
    expect(snapEdge(10.8, pauses)).toEqual({ at: 10.35, snapped: true });
    // From after a pause, the edge goes to the pause's near side, not across it.
    expect(snapEdge(5.6, pauses)).toEqual({ at: 5.25, snapped: true });
  });

  it("keeps an edge with no pause nearby where it was asked for", () => {
    expect(snapEdge(7.5, pauses)).toEqual({ at: 7.5, snapped: false });
  });

  it("drops a scrap of speech too short to show, so neighbouring cuts merge", () => {
    expect(cutOut([{ from: 0, to: 3.7 }, { from: 5.98, to: 11.5 }], 6.05, 7.5)).toEqual([
      { from: 0, to: 3.7 },
      { from: 7.5, to: 11.5 },
    ]);
  });

  it("takes the range out of the kept parts", () => {
    expect(cutOut([{ from: 0, to: 20 }], 5, 10)).toEqual([
      { from: 0, to: 5 },
      { from: 10, to: 20 },
    ]);
    expect(cutOut([{ from: 0, to: 8 }, { from: 12, to: 20 }], 6, 14)).toEqual([
      { from: 0, to: 6 },
      { from: 14, to: 20 },
    ]);
  });
});

describe("changing a cut's times", () => {
  it("puts the old cut back and cuts the new range, ends in pauses", () => {
    const kept = [
      { from: 0, to: 4.9 },
      { from: 10.3, to: 20 },
    ];
    const cut = { from: 4.9, to: 10.3, label: "Cut" };
    const r = retime(kept, cut, 4.6, 7.5, pauses);
    // 4.6 is 0.2 s before the first pause, so the start moves into it; nothing is near 7.5.
    expect(r.from).toEqual({ at: 4.85, snapped: true });
    expect(r.to).toEqual({ at: 7.5, snapped: false });
    expect(r.segments).toEqual([
      { from: 0, to: 4.85 },
      { from: 7.5, to: 20 },
    ]);
  });
});
