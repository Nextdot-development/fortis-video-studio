import { FFPROBE, capture } from "./ffmpeg";

export type Probe = {
  duration: number;
  /** Display size (rotation applied). */
  width: number;
  height: number;
  fps: number;
  video: { codec: string; pixFmt: string; profile: string; width: number; height: number; rotation: number } | null;
  audio: { codec: string; sampleRate: number; channels: number } | null;
};

type Stream = {
  codec_type: string;
  codec_name?: string;
  pix_fmt?: string;
  profile?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
};

const rate = (r?: string) => {
  const [a, b] = (r ?? "0/1").split("/").map(Number);
  return b ? a / b : 0;
};

export async function probe(file: string): Promise<Probe> {
  const out = JSON.parse(
    await capture(FFPROBE, ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]),
  ) as { streams: Stream[]; format: { duration?: string } };
  const v = out.streams.find((s) => s.codec_type === "video");
  const a = out.streams.find((s) => s.codec_type === "audio");
  const rotation = Number(v?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v?.tags?.rotate ?? 0);
  const turned = Math.abs(rotation) % 180 === 90;
  const video = v
    ? {
        codec: v.codec_name ?? "",
        pixFmt: v.pix_fmt ?? "",
        profile: v.profile ?? "",
        width: v.width ?? 0,
        height: v.height ?? 0,
        rotation,
      }
    : null;
  return {
    duration: Number(out.format.duration ?? 0),
    width: turned ? (v?.height ?? 0) : (v?.width ?? 0),
    height: turned ? (v?.width ?? 0) : (v?.height ?? 0),
    fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate),
    video,
    audio: a ? { codec: a.codec_name ?? "", sampleRate: Number(a.sample_rate ?? 0), channels: a.channels ?? 0 } : null,
  };
}

/** Vertical recordings become Shorts, everything else a long video. */
export const formatOf = (p: Pick<Probe, "width" | "height">) => (p.height > p.width ? "short" : "long") as "short" | "long";
