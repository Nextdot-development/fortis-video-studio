"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, FileText, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { PlanSection } from "@/components/new-edit/plan-section";
import { usePlanReader } from "@/hooks/use-plan-reader";
import { TimeInput } from "@/components/edit-panel/range-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import { clock } from "@/lib/client/time";
import { hospitalName } from "@/lib/brand/hospitals";
import type { Edit } from "@/lib/edits";
import { defaultGuardLines, type GuardClipChoice, type GuardLine, type GuardSettings } from "@/lib/render/guard";
import type { Timeline } from "@/lib/render/timeline";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

/** Guard of Honour: the lines of tribute (words, order, times) and how much of each clip is shown. */
export function TributeTab({ edit, save }: Props) {
  const timeline = edit.timeline as Timeline | null;
  const saved = ((edit.settings as { guard?: GuardSettings } | null)?.guard ?? {}) as GuardSettings;
  const standard = () => defaultGuardLines(edit.hospital ? hospitalName(edit.hospital) : null).map((text): GuardLine => ({ text }));
  const [lines, setLines] = useState<GuardLine[]>(() => saved.lines ?? standard());
  // Their own words: until a line is changed they follow the hospital chosen.
  const [own, setOwn] = useState(!!saved.lines);
  const [clips, setClips] = useState<Record<string, GuardClipChoice>>(saved.clips ?? {});
  const [state, setState] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  const total = timeline?.duration ?? 0;

  async function store(next: GuardSettings) {
    setState({ busy: true, note: null });
    const r = await save({ settings: { guard: next } });
    setState({ busy: false, note: r === true ? "Saved. Render again to see it in the film." : r });
  }
  /** Lines changed: shown at once; saved now, or (while typing) when the box is left. */
  const change = (next: GuardLine[], now = true) => {
    setOwn(true);
    setLines(next);
    if (now) void store({ lines: next, clips });
  };
  // The lines taken from a planning document, replacing these.
  const [reading, setReading] = useState(false);
  const reader = usePlanReader((plan) => {
    if (!plan.tribute?.length) return setState({ busy: false, note: "No tribute text was found in that document." });
    change(plan.tribute.map((text) => ({ text })));
    setReading(false);
  });
  const setClip = (key: string, patch: GuardClipChoice) => {
    const next = { ...clips, [key]: { ...clips[key], ...patch } };
    setClips(next);
    void store({ ...(own ? { lines } : {}), clips: next });
  };
  const move = (i: number, by: number) => {
    const next = [...lines];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    change(next);
  };
  /** When a line is up in the film, as the timeline has it. */
  const shown = (text: string) => timeline?.captions?.find((c) => c.text === text.replace(/\s+/g, " ").trim()) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Lines of tribute</CardTitle>
          <CardDescription>Shown one at a time in a black box, fading in and out. They are spread over the first part of the film; give a line its own time in the film to change that.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ol className="flex flex-col gap-3">
            {lines.map((l, i) => {
              const now = shown(l.text);
              const from = l.at?.from ?? now?.start ?? null;
              const to = l.at?.to ?? now?.end ?? null;
              const setTime = (which: "from" | "to", v: number | null) => {
                if (v === null) return change(lines.map((x, k) => (k === i ? { ...x, at: null } : x)));
                const a = which === "from" ? v : (from ?? 0);
                const b = which === "to" ? v : Math.max(to ?? 0, a + 3);
                if (b <= a + 0.5) return setState({ busy: false, note: "A line must end after it starts." });
                change(lines.map((x, k) => (k === i ? { ...x, at: { from: a, to: b } } : x)));
              };
              return (
                <li key={i} className="flex flex-col gap-2 rounded-sm border px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 text-right text-13 text-muted-foreground tabular-nums">{i + 1}.</span>
                    <Input
                      aria-label={`Line ${i + 1}`}
                      value={l.text}
                      maxLength={200}
                      onChange={(e) => change(lines.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)), false)}
                      onBlur={() => own && void store({ lines, clips })}
                    />
                    <Button size="icon-sm" variant="ghost" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Move line ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove line ${i + 1}`} onClick={() => change(lines.filter((_, k) => k !== i))}>
                      <X />
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-7 text-13 text-muted-foreground">
                    In the film
                    <TimeInput key={`f${from}`} value={from} placeholder="0:00" label={`Line ${i + 1} appears at`} onCommit={(v) => setTime("from", v)} />
                    to
                    <TimeInput key={`t${to}`} value={to} placeholder="0:05" label={`Line ${i + 1} goes at`} onCommit={(v) => setTime("to", v)} />
                    {l.at ? (
                      <Button size="sm" variant="ghost" onClick={() => setTime("from", null)}>
                        <RotateCcw /> Automatic
                      </Button>
                    ) : (
                      <span>automatic</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => change([...lines, { text: "" }], false)} disabled={lines.length >= 20}>
              <Plus /> Add a line
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (reader.clear(), setReading((r) => !r))}>
              <FileText /> {reading ? "Keep these lines" : "Use a planning document"}
            </Button>
            {own && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setOwn(false);
                  setLines(standard());
                  void store({ clips });
                }}
              >
                <RotateCcw /> Back to the standard lines
              </Button>
            )}
          </div>
          {reading && <PlanSection reader={reader} label="Planning document" description="Its text replaces the lines above." summary={null} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Clips</CardTitle>
          <CardDescription>
            {total ? `${clock(total, false)} before the end screen. ` : ""}Times are in each clip. A clip over 15 s shows its middle 12 s unless you choose. To add clips or change their order, use “Change parts” in the Film tab.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="rounded-sm border">
            {(timeline?.guard?.clips ?? []).map((c, i) => (
              <li key={c.key} className="flex flex-wrap items-center gap-3 border-b px-3.5 py-2.5 text-sm last:border-b-0">
                <span className="w-5 text-right text-13 text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate font-medium" title={c.name}>
                  {c.name}
                  <span className="font-normal text-muted-foreground"> · {clock(c.duration, false)}</span>
                </span>
                {!c.off && (
                  <span className="flex items-center gap-2 text-13 text-muted-foreground">
                    <TimeInput key={`f${c.from}`} value={c.from} placeholder="0:00" label={`${c.name}: shown from`} onCommit={(v) => setClip(c.key, { from: v ?? 0, to: c.to })} />
                    to
                    <TimeInput key={`t${c.to}`} value={c.to} placeholder={clock(c.duration)} label={`${c.name}: shown to`} onCommit={(v) => setClip(c.key, { from: c.from, to: v ?? c.duration })} />
                  </span>
                )}
                <Switch checked={!c.off} onCheckedChange={(on) => setClip(c.key, { off: !on })} aria-label={`Show ${c.name} in the film`} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <p className="flex min-h-5 items-center gap-2 text-13 text-muted-foreground" role="status">
        {state.busy ? (
          <>
            <Loader2 className="size-3.5 animate-spin" /> Saving…
          </>
        ) : (
          state.note
        )}
      </p>
    </div>
  );
}
