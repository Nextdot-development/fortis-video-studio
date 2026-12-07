import { ffmpeg } from "./ffmpeg";
import type { Probe } from "./probe";

/** Input options that decode a recording on the Intel graphics chip, keeping the frames there for vpp_qsv. */
export const QSV_INPUT = ["-hwaccel", "qsv", "-hwaccel_output_format", "qsv"];

const known = new Map<string, Promise<boolean>>();

/**
 * Whether this recording can be decoded and framed on the Intel graphics chip (Quick Sync). Measured on a 4K
 * recording, decoding and scaling there took the film's encode from 10.2 s to 6.6 s per 30 s of recording; the
 * processor then only draws the overlays and encodes. Checked once per kind of recording by decoding two frames;
 * anything unusual (10-bit, full-range phone video, no Intel graphics) stays on the processor. STUDIO_HWACCEL=off
 * turns it off.
 */
export function qsvFor(file: string, p: Probe): Promise<boolean> {
  if (process.env.STUDIO_HWACCEL === "off") return Promise.resolve(false);
  const v = p.video;
  if (!v || !["h264", "hevc"].includes(v.codec) || v.pixFmt !== "yuv420p" || v.rotation) return Promise.resolve(false);
  const key = `${v.codec}|${v.profile}|${v.width}x${v.height}`;
  let hit = known.get(key);
  if (!hit) {
    hit = ffmpeg([
      "-v", "error", ...QSV_INPUT, "-t", "0.3", "-i", file, "-an",
      "-vf", "vpp_qsv=w=64:h=36:format=nv12,hwdownload,format=nv12", "-frames:v", "2", "-f", "null", "-",
    ]).then(
      () => true,
      () => false,
    );
    known.set(key, hit);
  }
  return hit;
}
