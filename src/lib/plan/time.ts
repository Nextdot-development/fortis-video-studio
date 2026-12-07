/** "1:05", "01:05", "1:02:05" → seconds. Returns null for anything else. */
export function parseTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), m[3] === undefined ? null : Number(m[3])];
  if (b > 59 || (c !== null && c > 59)) return null;
  return c === null ? a * 60 + b : a * 3600 + b * 60 + c;
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?`;
export const DASH = String.raw`\s*[-–—]\s*`;
