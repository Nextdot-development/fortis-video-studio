"use client";

import { clock } from "@/lib/client/time";
import type { Segment } from "@/lib/render/timeline";
import { cn } from "@/lib/utils";

type Word = { text: string; start: number; end: number };

type Props = {
  words: Word[];
  /** Kept parts of the recording: words outside them are shown as cut. */
  segments: Segment[];
  /** The word picked as the start of a new cut, if any. */
  pickedFrom: number | null;
  onWord: (w: Word) => void;
};

/** The recording's words; click one to start a cut there, then another to end it. */
export function TranscriptView({ words, segments, pickedFrom, onWord }: Props) {
  const kept = (w: Word) => segments.some((s) => (w.start + w.end) / 2 >= s.from && (w.start + w.end) / 2 <= s.to);
  return (
    <div className="max-h-64 overflow-y-auto rounded-sm border bg-card p-3.5 text-sm leading-7">
      {words.map((w, i) => (
        <button
          key={i}
          type="button"
          title={`${clock(w.start)} – ${clock(w.end)}`}
          onClick={() => onWord(w)}
          className={cn(
            "mr-1 rounded-xs px-0.5 transition-colors duration-150 hover:bg-accent",
            !kept(w) && "text-muted-foreground line-through",
            pickedFrom !== null && Math.abs(w.start - pickedFrom) < 0.001 && "bg-secondary-hover",
          )}
        >
          {w.text}
        </button>
      ))}
    </div>
  );
}

/** The words spoken inside a stretch of the recording. */
export const wordsBetween = (words: Word[], from: number, to: number) =>
  words
    .filter((w) => (w.start + w.end) / 2 >= from && (w.start + w.end) / 2 <= to)
    .map((w) => w.text)
    .join(" ");
