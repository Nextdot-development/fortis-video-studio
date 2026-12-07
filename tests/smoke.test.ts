import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";

describe("toolchain", () => {
  it("has ffmpeg and ffprobe binaries", () => {
    expect(ffmpegPath && existsSync(ffmpegPath)).toBe(true);
    expect(existsSync(ffprobe.path)).toBe(true);
  });
});
