import { Scissors } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { formatTime } from "@/lib/plan/time";
import type { Plan } from "@/lib/plan/types";
import { withTitles } from "@/lib/plan/centre";
import { planClips } from "@/lib/plan/clips";

const range = (from: number, to: number | null) => `${formatTime(from)}${to === null ? "" : `–${formatTime(to)}`}`;

type Row = (Plan["blocks"][number] & { cut?: false }) | (Plan["cuts"][number] & { cut: true });

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** In time order; with several camera files, each file's rows together, in the document's order. */
const rows = (plan: Plan): Row[] => {
  const clips = planClips(plan);
  const at = (r: Row) => (r.clip ? clips.indexOf(r.clip) : -1);
  return [...plan.blocks, ...plan.cuts.map((c) => ({ ...c, cut: true as const }))].sort((a, b) => at(a) - at(b) || a.from - b.from);
};

function Times({ row }: { row: Row }) {
  return (
    <>
      {row.clip && <span className="block text-muted-foreground">{row.clip}</span>}
      {range(row.from, row.to)}
    </>
  );
}

export function PlanSummary({ plan: read }: { plan: Plan }) {
  // Older plans: "Centre OST:" read as text is shown as the title card it is.
  const plan = withTitles(read);
  const issues = [...plan.problems, ...plan.warnings];
  const slides = new Set(plan.blocks.flatMap((b) => b.slides.map((s) => s.number))).size;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Badge>{plan.mode === "script" ? "Script (long video)" : "On-screen text table"}</Badge>
        <Badge>{plural(plan.blocks.length, "block")}</Badge>
        <Badge>{plural(plan.cuts.length, "cut")}</Badge>
        <Badge>{plural(slides, "slide")}</Badge>
        {plan.start && <Badge>Starts {formatTime(plan.start.time)}{plan.start.cue && ` “${plan.start.cue}”`}</Badge>}
        {plan.end && <Badge>Ends {formatTime(plan.end.time)}{plan.end.cue && ` “${plan.end.cue}”`}</Badge>}
      </div>
      {issues.length > 0 && (
        <Alert variant="warning" title={plan.problems.length ? "Some lines could not be read" : "Check these lines"}>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-13">
            {issues.map((p, i) => (
              <li key={i}>
                <span className="font-medium">{p.reason}:</span> {p.text}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      <div className="max-h-96 overflow-y-auto rounded-sm border">
        <table className="w-full text-13">
          <tbody>
            {rows(plan).map((b, i) =>
              b.cut ? (
                <tr key={i} className="border-b bg-muted text-muted-foreground last:border-b-0">
                  <td className="w-28 px-3 py-2 font-mono text-xs tabular-nums"><Times row={b} /></td>
                  <td className="px-3 py-2" colSpan={2}>
                    <span className="flex items-center gap-1.5">
                      <Scissors className="size-3.5" /> Cut
                    </span>
                  </td>
                </tr>
              ) : (
                <tr key={i} className="border-b last:border-b-0">
                  <td className="w-28 px-3 py-2 align-top font-mono text-xs tabular-nums"><Times row={b} /></td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      {b.intro && <Badge>Name plate</Badge>}
                      {b.titleCard && <Badge>Title card: {b.titleCard}</Badge>}
                      <span className="line-clamp-2">{b.text}</span>
                    </span>
                  </td>
                  <td className="w-28 px-3 py-2 text-right align-top text-muted-foreground">{b.slides.map((s) => `Slide ${s.number}`).join(", ")}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
