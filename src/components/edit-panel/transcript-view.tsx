"use client";

import { clock } from "@/lib/client/time";
import { isKept, pauseAfter } from "@/lib/render/cuts";
import type { Segment } from "@/lib/render/timeline";
import { cn } from "@/lib/utils";

type Word = { text: string; start: number; end: number };

type Props = {
  words: Word[];
  /** Kept parts of the recording: words outside them are shown as cut. */
  segments: Segment[];
  /** The word last clicked (Shift+click acts on every word from there). */
  anchor: number | null;
  onWord: (w: Word, index: number, range: boolean) => void;
  /** A pause clicked (the one after word `index`): cut it down to a breath, or put it back. */
  onPause?: (index: number) => void;
  /** The language of the words, for screen readers and the browser's fonts. */
  lang?: string;
};

/**
 * The recording's words: click one in the film to cut it, a crossed-out one to put it back; Shift+click does the same
 * to every word from the one last clicked.
 */
export function TranscriptView({ words, segments, anchor, onWord, onPause, lang }: Props) {
  const kept = (w: Word) => isKept(segments, w);
  return (
    <div lang={lang} className="max-h-64 overflow-y-auto rounded-sm border bg-card p-3.5 text-sm leading-7">
      {words.map((w, i) => (
        <button
          key={i}
          type="button"
          title={`${clock(w.start)} – ${clock(w.end)} · ${kept(w) ? "click to cut" : "click to put back"}`}
          aria-pressed={!kept(w)}
          onClick={(e) => onWord(w, i, e.shiftKey)}
          className={cn(
            "mr-1 rounded-xs px-0.5 transition-colors duration-150 hover:bg-accent",
            !kept(w) && "text-muted-foreground line-through",
            anchor === i && "ring-1 ring-ring",
          )}
        >
          {w.text}
        </button>
      )).flatMap((el, i) => {
        // The pause after this word, when there is one: its length in the film; click to cut it or put it back.
        const p = onPause ? pauseAfter(segments, words, i) : null;
        if (!p) return [el];
        const cut = p.kept < 0.2;
        return [
          el,
          <button
            key={`p${i}`}
            type="button"
            onClick={() => onPause!(i)}
            title={cut ? `Pause of ${(p.to - p.from).toFixed(1)} s, cut to a breath: click to put it back` : `Pause of ${p.kept.toFixed(1)} s in the film: click to cut it`}
            aria-label={cut ? `Put back the pause of ${(p.to - p.from).toFixed(1)} seconds` : `Cut the pause of ${p.kept.toFixed(1)} seconds`}
            className={cn(
              "mr-1 inline-flex items-center rounded-xs border px-1 font-mono text-[11px] leading-4 tabular-nums transition-colors duration-150 hover:bg-accent",
              cut ? "border-dashed text-muted-foreground line-through" : "text-muted-foreground",
            )}
          >
            ⏸ {(cut ? p.to - p.from : p.kept).toFixed(1)}s
          </button>,
        ];
      })}
    </div>
  );
}

/** The words spoken inside a stretch of the recording. */
export const wordsBetween = (words: Word[], from: number, to: number) =>
  words
    .filter((w) => (w.start + w.end) / 2 >= from && (w.start + w.end) / 2 <= to)
    .map((w) => w.text)
    .join(" ");
