"use client";

import { useState } from "react";
import { BrollAdd } from "@/components/edit-panel/broll-add";
import { TimeBox } from "@/components/edit-panel/broll-slide-card";
import type { PlateAt } from "@/components/edit-panel/plate-timing";
import { transcriptLines } from "@/components/edit-panel/transcript-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FileRef } from "@/lib/prepare";
import { formatTime } from "@/lib/plan/time";

type Word = { text: string; start: number; end: number };

type Props = {
  number: number;
  words: Word[] | null;
  /** Where it plays if no line is chosen (recording seconds). */
  initial: PlateAt;
  onAdd: (at: PlateAt, ref: FileRef) => Promise<boolean>;
  onCancel: () => void;
};

/**
 * A new b-roll for a BG cut made without a planning document: when it plays (a line of the transcript, or times
 * typed in), then its video or photo.
 */
export function BrollNew({ number, words, initial, onAdd, onCancel }: Props) {
  const lines = words?.length ? transcriptLines(words) : [];
  const [at, setAt] = useState<PlateAt>(initial);
  const [line, setLine] = useState<string>("");
  const [shown, setShown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const setTime = (which: "from" | "to", v: number) => {
    const next = { ...at, [which]: v };
    if (which === "from" && next.to - next.from < 0.5) next.to = Math.round((v + (at.to - at.from)) * 10) / 10;
    if (next.to - next.from < 0.5) return setError("The end must be at least half a second after the start.");
    setError(null);
    setLine("");
    setAt(next);
  };

  return (
    <div className="flex flex-col gap-4 rounded-sm border p-4">
      <span className="text-sm font-medium">B-roll {number}</span>
      <section className="flex flex-col gap-2">
        <h4 className="text-13 font-medium">When it plays</h4>
        {lines.length > 0 && (
          <Select
            value={line}
            onValueChange={(v) => {
              const l = lines[Number(v)];
              if (!l) return;
              setLine(v);
              setError(null);
              setAt({ from: Math.round(l.from * 10) / 10, to: Math.round(l.to * 10) / 10 });
              setShown((n) => n + 1);
            }}
          >
            <SelectTrigger aria-label={`When b-roll ${number} plays`} className="w-full">
              <SelectValue placeholder="When the doctor says…" />
            </SelectTrigger>
            <SelectContent className="max-w-[min(640px,90vw)]">
              {lines.map((l, i) => (
                <SelectItem key={i} value={String(i)}>
                  <span className="font-mono text-xs tabular-nums">{formatTime(l.from)}</span> <span className="truncate">{l.text}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <div key={shown} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Start
            <TimeBox value={at.from} label={`B-roll ${number} starts at`} onCommit={(v) => setTime("from", v)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            End
            <TimeBox value={at.to} label={`B-roll ${number} ends at`} onCommit={(v) => setTime("to", v)} />
          </label>
        </div>
        {error && <p className="text-xs text-destructive-hover">{error}</p>}
        <p className="text-xs text-muted-foreground">Times are from the original recording, the same as in the transcript. You can change them later.</p>
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="text-13 font-medium">Video or photo</h4>
        <BrollAdd onReady={(ref) => onAdd(at, ref)} onCancel={onCancel} />
      </section>
    </div>
  );
}
