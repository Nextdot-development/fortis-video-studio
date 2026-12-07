import type { FullEdit } from "@/hooks/use-edit";
import { clock, toRaw } from "@/lib/client/time";
import { cutsOf } from "@/lib/render/cuts";
import type { Timeline } from "@/lib/render/timeline";

type Span = { from: number; to: number; title: string };

/** Where the cuts, on-screen text and b-roll fall, drawn along the raw recording. */
export function EditStrip({ edit }: { edit: FullEdit }) {
  const timeline = edit.timeline as Timeline | null;
  const total = edit.recording?.duration ?? 0;
  if (!timeline || total <= 0) return null;
  const raw = (t: number) => toRaw(timeline.segments, t);
  const rows: { label: string; color: string; spans: Span[] }[] = [
    {
      label: "Cuts",
      color: "bg-[#f87171]",
      spans: cutsOf(timeline.segments, total).map((c) => ({ from: c.from, to: c.to, title: `Cut ${clock(c.from)}–${clock(c.to)}` })),
    },
    {
      label: "On-screen text",
      color: "bg-info",
      spans: timeline.panels.map((p) => ({ from: raw(p.start), to: raw(p.end), title: p.text })),
    },
    {
      label: "B-roll",
      color: "bg-[#a78bfa]",
      spans: timeline.brolls.map((b) => ({ from: raw(b.start), to: raw(b.end), title: `Slide ${b.slide}` })),
    },
  ];
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / total) * 100))}%`;
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 text-13">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <span className="text-muted-foreground">{r.label}</span>
          <div className="relative h-2.5 rounded-full bg-muted" role="img" aria-label={`${r.label}: ${r.spans.length}`}>
            {r.spans.map((s, i) => (
              <span
                key={i}
                title={s.title}
                className={`absolute inset-y-0 rounded-full ${r.color}`}
                style={{ left: pct(s.from), width: `max(4px, ${pct(s.to - s.from)})` }}
              />
            ))}
          </div>
        </div>
      ))}
      <span />
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>0:00</span>
        <span>{clock(total / 2, false)}</span>
        <span>{clock(total, false)}</span>
      </div>
    </div>
  );
}
