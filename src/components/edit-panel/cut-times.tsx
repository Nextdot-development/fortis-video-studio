"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { TimeField } from "@/components/edit-panel/block-editor";
import { Button } from "@/components/ui/button";
import { clock } from "@/lib/client/time";
import { retime, type Cut } from "@/lib/render/cuts";
import type { Segment } from "@/lib/render/timeline";

type Props = {
  cut: Cut;
  segments: Segment[];
  duration: number;
  pauses: { start: number; end: number }[];
  onSave: (segments: Segment[]) => Promise<true | string>;
  /** Called after saving (with what to tell the editor) or on Cancel (with null). */
  onDone: (message: string | null) => void;
};

/** A cut's start and end as editable times, in place in the list. */
export function CutTimes({ cut, segments, duration, pauses, onSave, onDone }: Props) {
  const [from, setFrom] = useState<number | null>(cut.from);
  const [to, setTo] = useState<number | null>(cut.to);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem =
    from === null || to === null
      ? "Enter both times."
      : to <= from + 0.2
        ? "The end must be after the start."
        : from < 0 || to > duration + 0.01
          ? `Times must be within the recording (0:00 – ${clock(duration)}).`
          : null;

  async function apply() {
    if (problem) return;
    const r = retime(segments, cut, from!, to!, pauses);
    if (r.to.at - r.from.at < 0.2) return setError("That stretch is too short to cut.");
    setBusy(true);
    const result = await onSave(r.segments);
    setBusy(false);
    if (result !== true) return setError(result);
    const loose = [!r.from.snapped && clock(r.from.at), !r.to.snapped && clock(r.to.at)].filter(Boolean);
    onDone(
      `Cut moved to ${clock(r.from.at)} – ${clock(r.to.at)}.${loose.length ? ` No pause near ${loose.join(" or ")}, so the cut is exactly there: listen to it.` : ""}`,
    );
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <TimeField value={cut.from} label="Cut starts at" placeholder="0:00.0" onChange={setFrom} />
        <span className="text-muted-foreground">–</span>
        <TimeField value={cut.to} label="Cut ends at" placeholder="0:00.0" onChange={setTo} />
        <Button type="button" variant="outline" size="sm" disabled={!!problem || busy} onClick={() => void apply()}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} Save times
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onDone(null)} disabled={busy}>
          Cancel
        </Button>
      </div>
      <p className={problem || error ? "text-13 text-destructive-hover" : "text-13 text-muted-foreground"}>
        {problem ?? error ?? "Times in the raw recording. Each end moves into the nearest pause (within 0.6 s)."}
      </p>
    </div>
  );
}
