import type { FullEdit } from "@/hooks/use-edit";
import { clock } from "@/lib/client/time";
import { cutsOf } from "@/lib/render/cuts";
import type { Timeline } from "@/lib/render/timeline";

/** Original length, edited length and what the cuts took out. */
export function EditSummary({ edit }: { edit: FullEdit }) {
  const timeline = edit.timeline as Timeline | null;
  const original = edit.recording?.duration ?? null;
  const final = timeline?.duration ?? null;
  const cuts = timeline && original ? cutsOf(timeline.segments, original).length : null;
  const change = original && final !== null ? Math.round(((final - original) / original) * 100) : null;
  const cell = "min-w-0 px-4 py-3";
  return (
    <div className="grid grid-cols-3 divide-x rounded-lg border bg-card shadow-sm">
      <div className={cell}>
        <p className="text-13 text-muted-foreground">Original</p>
        <p className="text-xl font-semibold tabular-nums">{original === null ? "—" : clock(original, false)}</p>
      </div>
      <div className={cell}>
        <p className="text-13 text-muted-foreground">Final</p>
        <p className="text-xl font-semibold tabular-nums">
          {final === null ? "—" : clock(final, false)}
          {change !== null && change !== 0 && <span className="ml-1.5 text-xs font-medium text-ok">{change > 0 ? `+${change}` : `−${-change}`}%</span>}
        </p>
      </div>
      <div className={cell}>
        <p className="text-13 text-muted-foreground">Removed</p>
        <p className="text-xl font-semibold tabular-nums">
          {original !== null && final !== null ? `${Math.max(0, original - final).toFixed(1)} s` : "—"}
          {cuts !== null && <span className="ml-1.5 inline-block text-13 font-normal text-muted-foreground">· {cuts} cut{cuts === 1 ? "" : "s"}</span>}
        </p>
      </div>
    </div>
  );
}
