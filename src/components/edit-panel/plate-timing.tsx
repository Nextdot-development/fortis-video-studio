"use client";

import { useState } from "react";
import { TimeField } from "@/components/edit-panel/block-editor";
import { Label } from "@/components/ui/label";
import { tabClass, tabListClass } from "@/components/ui/tabs";
import { clock } from "@/lib/client/time";

export type PlateAt = { from: number; to: number };

type Props = {
  /** Times set by hand (raw-recording seconds), or null for automatic. */
  at: PlateAt | null;
  /** Where the automatic placement puts the plate now, in raw-recording seconds. */
  automatic: PlateAt | null;
  onChange: (at: PlateAt | null) => void;
  /** What is being timed, for the field labels ("Name plate", "Slide 2 b-roll"). */
  name?: string;
  /** Help under the control, for automatic and for hand-set times. */
  autoHelp?: string;
  handHelp?: string;
  /** Times to start from when there is no automatic placement (else "Set times" is unavailable). */
  suggested?: PlateAt | null;
  /** Shown instead of the times when there is no automatic placement. */
  autoEmpty?: string;
};

/** When the name plate (with the doctor's details) is on screen: automatic, or start and end set by hand. */
export function PlateTiming({
  at,
  automatic,
  onChange,
  name = "Name plate",
  autoHelp = "Placed where no text or b-roll is on screen, at or after the “dr intro” row.",
  handHelp = "Times in the raw recording, like the planning document. Text that would sit under the plate waits until it closes; a short span plays the plate’s opening and closing faster.",
  suggested = null,
  autoEmpty = "Worked out when the recording is ready.",
}: Props) {
  const start = automatic ?? suggested;
  // Bumped when "Set times" fills the boxes, so they show the filled-in times (they keep their own text while typing).
  const [filled, setFilled] = useState(0);
  const range = (r: PlateAt) => `${clock(r.from)} – ${clock(r.to)}`;
  return (
    <div className="flex flex-col gap-2">
      <Label>When it shows</Label>
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label={`${name} timing`} className={tabListClass}>
          <button type="button" role="tab" aria-selected={!at} className={tabClass} onClick={() => onChange(null)}>
            Automatic
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!!at}
            className={tabClass}
            disabled={!start && !at}
            onClick={() => {
              if (at || !start) return;
              setFilled((n) => n + 1);
              onChange({ from: start.from, to: start.to });
            }}
          >
            Set times
          </button>
        </div>
        {at ? (
          <div key={filled} className="flex items-center gap-2">
            <TimeField value={at.from} label={`${name} starts at`} placeholder="0:00" onChange={(v) => v !== null && onChange({ from: v, to: at.to })} />
            <span className="text-muted-foreground">–</span>
            <TimeField value={at.to} label={`${name} ends at`} placeholder="0:07" onChange={(v) => v !== null && onChange({ from: at.from, to: v })} />
          </div>
        ) : (
          <span className="text-13 text-muted-foreground tabular-nums">{automatic ? range(automatic) : autoEmpty}</span>
        )}
      </div>
      <p className="text-13 text-muted-foreground">{at ? handHelp : autoHelp}</p>
    </div>
  );
}
