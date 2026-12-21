"use client";

import { useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { FullEdit } from "@/hooks/use-edit";
import { clock, parseClock } from "@/lib/client/time";
import type { Edit, Recording } from "@/lib/edits";
import { findWords, startAt, type WordMatch } from "@/lib/find-words";

type Range = { start?: number | null; end?: number | null; startWord?: string; endWord?: string };

/**
 * A time in the recording ("1:05", "65"), or empty. Takes effect when the box is left or Enter is pressed; a time it
 * cannot read turns red and goes back.
 */
export function TimeInput({ value, placeholder, label, onCommit, disabled }: { value: number | null; placeholder: string; label: string; onCommit: (v: number | null) => void; disabled?: boolean }) {
  const [text, setText] = useState(value === null ? "" : clock(value));
  const [bad, setBad] = useState(false);
  const commit = () => {
    if (!text.trim()) {
      setBad(false);
      if (value !== null) onCommit(null);
      return;
    }
    const v = parseClock(text);
    if (v === null) {
      setBad(true);
      setText(value === null ? "" : clock(value));
      return;
    }
    setBad(false);
    if (value === null || Math.abs(v - value) > 0.04) onCommit(v);
  };
  return (
    <Input
      value={text}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={bad}
      disabled={disabled}
      className="w-28 font-mono text-13 tabular-nums"
      onChange={(e) => (setText(e.target.value), setBad(false))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

/** A time ("1:05", "65") or words said in the recording ("appendix"). What cannot be found stays in the box, in red. */
function WordOrTimeInput({ value, word, label, onTime, onWords, disabled }: { value: number | null; word?: string; label: string; onTime: (v: number | null) => void; onWords: (text: string) => boolean; disabled?: boolean }) {
  const shown = word ?? (value === null ? "" : clock(value));
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  const commit = () => {
    const typed = text.trim();
    if (typed === shown) return;
    if (!typed) return onTime(null);
    const t = parseClock(typed);
    if (t !== null) return onTime(t);
    if (!onWords(typed)) setBad(true);
  };
  return (
    <Input
      value={text}
      placeholder="Word or time"
      aria-label={label}
      aria-invalid={bad}
      disabled={disabled}
      className="w-52 text-13 tabular-nums"
      onChange={(e) => (setText(e.target.value), setBad(false))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

/**
 * Where the video starts and ends in the recording, for every type. From the planning document when it gives them;
 * set here when it does not (or to change them), as a time or as words said there (found in the transcript, the
 * other places they are said offered beside it). Optional: without them a Short runs from the planning document's first
 * line to its last, other types from the first word said to the last (render/timeline.ts withBounds).
 */
export function RangeCard({ edit, save }: { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> }) {
  const range = ((edit.settings as { range?: Range } | null)?.range ?? {}) as Range;
  const plan = { start: edit.plan?.start?.time ?? null, end: edit.plan?.end?.time ?? null };
  const locked = edit.status === "rendering" || edit.status === "preparing";
  const duration = edit.recording?.duration ?? 0;
  const [busy, setBusy] = useState(false);

  /** Saves one side; `word` when it was chosen by what is said there. */
  const store = async (which: "start" | "end", v: number | null | undefined, word?: string): Promise<boolean> => {
    const next: Range = { ...range, [which]: v, [`${which}Word`]: word };
    if (v === undefined) delete next[which];
    if (!word) delete next[`${which}Word`];
    const start = next.start === undefined ? plan.start : next.start;
    const end = next.end === undefined ? plan.end : next.end;
    if (start !== null && end !== null && end <= start + 0.5) return toast.error("The end must come after the start."), false;
    if (duration && ((start ?? 0) > duration || (end !== null && end > duration + 0.5))) return toast.error(`The recording is ${clock(duration, false)} long.`), false;
    setBusy(true);
    const r = await save({ settings: { range: next } });
    setBusy(false);
    if (r !== true) toast.error(r);
    return r === true;
  };

  // The words as said in Hindi or Marathi can be typed too.
  const native = edit.recording?.analysis?.native;
  const lists = [edit.recording?.transcript, native?.hi, native?.mr].filter((w) => !!w?.length) as NonNullable<Recording["transcript"]>[];
  const find = (text: string) => {
    for (const words of lists) {
      const found = findWords(words, text);
      if (found.length) return { words, found };
    }
    return null;
  };
  const timeOf = (which: "start" | "end", words: NonNullable<Recording["transcript"]>, m: WordMatch) => (which === "start" ? startAt(words, m) : m.end);

  const byWords = (which: "start" | "end", text: string): boolean => {
    if (!lists.length) return toast.error("There is no transcript yet. Transcribe the recording in the Cuts tab, or type a time."), false;
    const hit = find(text);
    if (!hit) return toast.error(`“${text}” is not in the transcript. Try another word, or type a time.`), false;
    // The first place it is said for the start, the last for the end; not on the wrong side of the other one.
    const other = which === "start" ? (range.end === undefined ? plan.end : range.end) : range.start === undefined ? plan.start : range.start;
    const fits = hit.found.filter((m) => other === null || (which === "start" ? m.start < other - 0.5 : m.end > other + 0.5));
    const pick = which === "start" ? fits[0] : fits.at(-1);
    if (!pick) return toast.error(which === "start" ? `“${text}” is only said after the end.` : `“${text}” is only said before the start.`), false;
    void store(which, timeOf(which, hit.words, pick), text);
    return true;
  };

  const row = (which: "start" | "end") => {
    const own = range[which];
    const word = range[`${which}Word`];
    const fromPlan = plan[which];
    const value = own === undefined ? fromPlan : own;
    const source = own === undefined ? (fromPlan !== null ? "from the planning document" : "automatic") : own === null ? "automatic" : word ? clock(own) : "set by you";
    const label = which === "start" ? "Start" : "End";
    const hit = word ? find(word) : null;
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-12 text-13 font-medium">{label}</span>
          <WordOrTimeInput
            key={`${which}-${value}-${word ?? ""}`}
            value={value}
            word={word}
            label={`${label} of the video in the recording: a word or a time`}
            disabled={locked || busy}
            onTime={(v) => void store(which, v)}
            onWords={(text) => byWords(which, text)}
          />
          <span className="text-xs text-muted-foreground tabular-nums">{source}</span>
          {value !== null && (
            <Button size="sm" variant="ghost" disabled={locked || busy} onClick={() => void store(which, null)}>
              <X /> Clear
            </Button>
          )}
          {own !== undefined && fromPlan !== null && (
            <Button size="sm" variant="ghost" disabled={locked || busy} onClick={() => void store(which, undefined)}>
              <RotateCcw /> Back to the planning document ({clock(fromPlan, false)})
            </Button>
          )}
        </div>
        {hit && hit.found.length > 1 && (
          <div className="ml-14 flex max-h-48 flex-col items-start gap-1 overflow-y-auto" role="group" aria-label={`Places “${word}” is said`}>
            {hit.found.map((m) => {
              const t = timeOf(which, hit.words, m);
              const on = value !== null && Math.abs(t - value) < 0.05;
              return (
                <Button key={m.start} size="sm" variant={on ? "outline" : "ghost"} aria-pressed={on} disabled={locked || busy} onClick={() => !on && void store(which, t, word)}>
                  <span className="tabular-nums">{clock(t)}</span>
                  <span className="font-normal text-muted-foreground">
                    {m.before} <span className="font-medium text-foreground">{m.said}</span> {m.after}
                  </span>
                </Button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start and end</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {row("start")}
        {row("end")}
      </CardContent>
    </Card>
  );
}
