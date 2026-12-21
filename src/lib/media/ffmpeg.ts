import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";

export const FFMPEG = process.env.FFMPEG_PATH ?? (ffmpegPath as unknown as string);
export const FFPROBE = process.env.FFPROBE_PATH ?? ffprobe.path;

type RunOptions = {
  /** Called with the output time reached, in seconds. */
  onProgress?: (seconds: number) => void;
  signal?: AbortSignal;
  /** Folder FFmpeg runs in, so files there can be named without their full path (keeps long commands short). */
  cwd?: string;
};

/** Runs ffmpeg; rejects with the last lines of its log on failure. */
export function ffmpeg(args: string[], opts: RunOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats", ...args], {
      signal: opts.signal,
      cwd: opts.cwd,
      windowsHide: true,
    });
    let log = "";
    child.stderr.on("data", (d: Buffer) => {
      log = (log + d.toString()).slice(-8000);
    });
    child.stdout.on("data", (d: Buffer) => {
      const m = /out_time_us=(\d+)/.exec(d.toString());
      if (m && opts.onProgress) opts.onProgress(Number(m[1]) / 1e6);
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}:\n${log.split("\n").slice(-15).join("\n")}`)),
    );
  });
}

/** Runs ffmpeg and returns what it writes to stdout (e.g. one encoded image). */
export function ffmpegOutput(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-v", "error", ...args], { windowsHide: true });
    const chunks: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(err || `ffmpeg exited with ${code}`))));
  });
}

/** Runs a program and returns its stdout. */
export function capture(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err || `exit ${code}`))));
  });
}
