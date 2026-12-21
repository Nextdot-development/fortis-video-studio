import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpeg } from "@/lib/media/ffmpeg";

const made: string[] = [];
/** A new temporary folder, deleted when the test file finishes (tests/setup.ts). */
export const tempDir = async () => {
  const d = await mkdtemp(path.join(tmpdir(), "vs-test-"));
  made.push(d);
  return d;
};
export async function cleanTempDirs() {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}

type ClipOptions = { width?: number; height?: number; fps?: number; seconds?: number; audio?: boolean; tone?: number };

/** A tiny test clip: colour bars plus a sine tone. */
export async function makeClip(file: string, o: ClipOptions = {}): Promise<string> {
  const { width = 320, height = 180, fps = 25, seconds = 1, audio = true, tone = 440 } = o;
  await ffmpeg([
    "-f", "lavfi", "-i", `testsrc2=s=${width}x${height}:r=${fps}:d=${seconds}`,
    ...(audio ? ["-f", "lavfi", "-i", `sine=f=${tone}:sample_rate=48000:d=${seconds}`] : []),
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    ...(audio ? ["-c:a", "aac", "-ac", "2"] : []),
    "-shortest", file,
  ]);
  return file;
}
