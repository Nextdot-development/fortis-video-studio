import { unlink, writeFile } from "node:fs/promises";
import { ffmpeg } from "./ffmpeg";
import { probe, type Probe } from "./probe";

/** Parts from the same camera can be joined without re-encoding. */
export function sameCamera(a: Probe, b: Probe): boolean {
  const v1 = a.video, v2 = b.video;
  if (!v1 || !v2) return false;
  const videoSame =
    v1.codec === v2.codec && v1.profile === v2.profile && v1.pixFmt === v2.pixFmt &&
    v1.width === v2.width && v1.height === v2.height && v1.rotation === v2.rotation &&
    Math.abs(a.fps - b.fps) < 0.01;
  const audioSame =
    (!a.audio && !b.audio) ||
    (!!a.audio && !!b.audio && a.audio.codec === b.audio.codec &&
      a.audio.sampleRate === b.audio.sampleRate && a.audio.channels === b.audio.channels);
  return videoSame && audioSame;
}

export type JoinResult = { probe: Probe; copied: boolean };

/**
 * Joins recording parts in order into `out`. Same-camera parts are stream-copied; otherwise every
 * part is scaled and padded to the first part's size and frame rate. Parts are deleted afterwards.
 */
export async function joinParts(
  parts: string[],
  out: string,
  onProgress?: (fraction: number) => void,
  /** Keep the part files after joining (a recording's parts can be rearranged later). */
  keep = false,
): Promise<JoinResult> {
  if (!parts.length) throw new Error("No parts to join");
  const probes = await Promise.all(parts.map(probe));
  const total = probes.reduce((s, p) => s + p.duration, 0) || 1;
  const progress = (t: number) => onProgress?.(Math.min(1, t / total));
  const copied = probes.every((p) => sameCamera(probes[0], p));

  if (copied) {
    const list = `${out}.txt`;
    await writeFile(list, parts.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    try {
      await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", out], { onProgress: progress });
    } finally {
      await unlink(list).catch(() => {});
    }
  } else {
    const { width: W, height: H } = probes[0];
    const fps = Math.round(probes[0].fps * 1000) / 1000 || 30;
    const inputs: string[] = [];
    const chains: string[] = [];
    let concat = "";
    probes.forEach((p, i) => {
      inputs.push("-i", parts[i]);
      chains.push(
        `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
        p.audio
          ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`
          : `aevalsrc=0:c=stereo:s=48000:d=${p.duration}[a${i}]`,
      );
      concat += `[v${i}][a${i}]`;
    });
    chains.push(`${concat}concat=n=${parts.length}:v=1:a=1[v][a]`);
    await ffmpeg(
      [...inputs, "-filter_complex", chains.join(";"), "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", out],
      { onProgress: progress },
    );
  }
  onProgress?.(1);
  const result = await probe(out);
  if (!keep) await Promise.all(parts.map((p) => unlink(p).catch(() => {})));
  return { probe: result, copied };
}
