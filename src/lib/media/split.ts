import { spawn } from "node:child_process";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";

/** Joins never fall this close to the start or end, or to each other (seconds). */
const MARGIN = 1;

/**
 * Where a recording joined from `count` camera files changes from one file to the next: the `count − 1` strongest
 * picture jumps (FFmpeg's scene score, on a small copy), at least a second apart and from the ends. Seconds, in order.
 */
export async function findJoins(file: string, count: number, duration: number): Promise<number[]> {
  if (count < 2) return [];
  const scores: { t: number; s: number }[] = [];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(FFMPEG, ["-v", "error", "-i", file, "-an", "-vf", "scale=160:-2,select='gte(scene,0)',metadata=print:file=-", "-f", "null", "-"], { windowsHide: true });
    let buf = "";
    let t = 0;
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const pts = /pts_time:([\d.]+)/.exec(line);
        if (pts) t = Number(pts[1]);
        const sc = /lavfi\.scene_score=([\d.]+)/.exec(line);
        if (sc) scores.push({ t, s: Number(sc[1]) });
      }
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error("Could not read the recording to find its parts."))));
  });
  const joins: number[] = [];
  for (const c of scores.filter((x) => x.t > MARGIN && x.t < duration - MARGIN).sort((a, b) => b.s - a.s)) {
    if (joins.every((j) => Math.abs(j - c.t) >= MARGIN)) joins.push(c.t);
    if (joins.length === count - 1) break;
  }
  if (joins.length < count - 1) throw new Error("Could not find where the files were joined.");
  return joins.sort((a, b) => a - b);
}

/** One stretch of `file` (seconds) as a file of its own, cut exactly (encoded again, high quality). */
export async function cutPart(file: string, from: number, to: number, out: string): Promise<void> {
  await ffmpeg([
    "-ss", from.toFixed(3), "-to", to.toFixed(3), "-i", file,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out,
  ]);
}
