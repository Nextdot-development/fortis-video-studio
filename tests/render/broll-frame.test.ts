import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { brollGeometry } from "@/lib/render/broll-frame";
import { brollChain } from "@/lib/render/film";
import { tempDir } from "../helpers/clips";

const W = 1080, H = 1920;

function greenDot(file: string): Promise<{ x: number; y: number }> {
  return new Promise((resolve, reject) => {
    const c = spawn(FFMPEG, ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const out: Buffer[] = [];
    c.stdout.on("data", (d: Buffer) => out.push(d));
    c.on("close", () => {
      const f = Buffer.concat(out);
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3;
        if (f[i + 1] > 200 && f[i] < 80 && f[i + 2] < 80) { sx += x; sy += y; n++; }
      }
      if (n) resolve({ x: sx / n, y: sy / n });
      else reject(new Error("dot not found"));
    });
  });
}

describe("b-roll framing: the preview math is what FFmpeg renders", () => {
  it.each([
    [{}],
    [{ scale: 0.5, x: 0.3, y: 0.6, zoom: 1.5, focusX: 0.7, focusY: 0.4 }],
    [{ scale: 1, zoom: 2.5, focusX: 0.1, focusY: 0.9 }],
  ])("frame %j", async (frame) => {
    const d = await tempDir();
    // 800×600 grey picture with a green dot at (560, 240).
    const media = path.join(d, "m.png");
    await ffmpeg(["-f", "lavfi", "-i", "color=c=gray:s=800x600", "-vf", "drawbox=x=552:y=232:w=16:h=16:color=0x00ff00:t=fill", "-frames:v", "1", media]);
    const g = brollGeometry(frame, W, H, 800, 600);
    const out = path.join(d, "o.png");
    await ffmpeg([
      "-f", "lavfi", "-i", `color=c=black:s=${W}x${H}`, "-i", media,
      "-filter_complex", `[1:v]${brollChain(g)}[b];[0:v][b]overlay=${g.box.left}:${g.box.top}`,
      "-frames:v", "1", out,
    ]);
    const k = g.media.width / 800;
    const expected = { x: g.box.left + g.media.left + 560 * k, y: g.box.top + g.media.top + 240 * k };
    const inBox = expected.x >= g.box.left && expected.x <= g.box.left + g.box.width && expected.y >= g.box.top && expected.y <= g.box.top + g.box.height;
    if (!inBox) return; // dot cropped away by this framing; nothing to compare
    const found = await greenDot(out);
    expect(Math.abs(found.x - expected.x)).toBeLessThan(2);
    expect(Math.abs(found.y - expected.y)).toBeLessThan(2);
  });
});
