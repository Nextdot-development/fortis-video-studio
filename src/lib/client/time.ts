/** "1:05.3" style times for the editor (tenths shown, so cuts are readable). */
export function clock(seconds: number, tenths = true): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const sec = tenths ? rest.toFixed(1).padStart(4, "0") : String(Math.floor(rest)).padStart(2, "0");
  return `${m}:${sec}`;
}

/** Parses "1:05", "1:05.5" or "65" into seconds; null if it is not a time. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = /^(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(t);
  if (!m || Number(m[2]) >= 60) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "5 h ago" style age of a timestamp. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** Maps a time in the edited film back to the raw recording (the inverse of the timeline's toOutput). */
export function toRaw(segments: { from: number; to: number }[], t: number): number {
  let acc = 0;
  for (const s of segments) {
    const len = s.to - s.from;
    if (t <= acc + len) return s.from + (t - acc);
    acc += len;
  }
  return segments.at(-1)?.to ?? t;
}
