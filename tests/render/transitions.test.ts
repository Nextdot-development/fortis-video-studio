import { describe, expect, it } from "vitest";
import { jumpTimes, slideTimes } from "@/lib/render/transitions";

describe("transitions", () => {
  it("slides at every b-roll edge, once where b-roll follows b-roll, never at the film's ends", () => {
    const brolls = [
      { slide: 1, start: 0, end: 3 },
      { slide: 2, start: 10, end: 12 },
      { slide: 3, start: 12, end: 14 },
      { slide: 4, start: 18, end: 20 },
    ];
    expect(slideTimes(brolls, 20)).toEqual([3, 10, 12, 14, 18]);
  });

  it("flashes only at joins the viewer sees on the doctor", () => {
    const segments = [
      { from: 0, to: 5 },
      { from: 7, to: 12 },
      { from: 14, to: 20 },
      { from: 22, to: 30 },
    ];
    // Joins at 5, 10 and 16 s of output; b-roll covers 9–11 s.
    expect(jumpTimes(segments, [{ slide: 1, start: 9, end: 11 }], 24)).toEqual([5, 16]);
  });

  it("leaves a join right next to b-roll to the slide", () => {
    const segments = [
      { from: 0, to: 5 },
      { from: 7, to: 12 },
    ];
    expect(jumpTimes(segments, [{ slide: 1, start: 5.1, end: 8 }], 10)).toEqual([]);
  });
});
