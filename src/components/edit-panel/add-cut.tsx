"use client";

import { useState } from "react";
import { Headphones, Loader2, Plus } from "lucide-react";
import { TimeField } from "@/components/edit-panel/block-editor";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { clock } from "@/lib/client/time";
import { cutOut, snapEdge } from "@/lib/render/cuts";
import type { Segment } from "@/lib/render/timeline";

type Props = {
  segments: Segment[];
  duration: number;
  pauses: { start: number; end: number }[];
  canListen: boolean;
  onListen: (from: number, to: number) => void;
  /** Saves the new kept parts; true or the error. */
  onSave: (segments: Segment[]) => Promise<true | string>;
  /** Times picked by clicking words in the transcript. */
  initialFrom?: number | null;
  initialTo?: number | null;
};

/** Takes out a stretch of the recording chosen by hand; each edge moves into a pause when one is close. */
export function AddCut({ segments, duration, pauses, canListen, onListen, onSave, initialFrom = null, initialTo = null }: Props) {
  const [from, setFrom] = useState<number | null>(initialFrom);
  const [to, setTo] = useState<number | null>(initialTo);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [fields, setFields] = useState(0);

  const problem =
    from === null || to === null
      ? null
      : to <= from + 0.2
        ? "The end must be after the start."
        : from < 0 || to > duration + 0.01
          ? `Times must be within the recording (0:00 – ${clock(duration)}).`
          : null;
  const ready = from !== null && to !== null && !problem;

  async function add() {
    if (!ready) return;
    const a = snapEdge(from!, pauses);
    const b = snapEdge(to!, pauses);
    if (b.at - a.at < 0.2) return setMessage({ text: "That stretch is too short to cut.", error: true });
    setBusy(true);
    const result = await onSave(cutOut(segments, a.at, b.at));
    setBusy(false);
    if (result !== true) return setMessage({ text: result, error: true });
    const loose = [!a.snapped && clock(a.at), !b.snapped && clock(b.at)].filter(Boolean);
    setMessage({
      text: `Cut ${clock(a.at)} – ${clock(b.at)} added.${
        loose.length ? ` No pause near ${loose.join(" or ")}, so the cut is exactly there: listen to it in the list.` : " Both ends sit in pauses."
      }`,
    });
    setFrom(null);
    setTo(null);
    setFields((n) => n + 1);
  }

  return (
    <div className="flex flex-col gap-2 rounded-sm border p-3.5">
      <Label>Add a cut</Label>
      <div key={fields} className="flex flex-wrap items-center gap-2">
        <TimeField value={from} label="Cut from" placeholder="0:12.0" onChange={setFrom} />
        <span className="text-muted-foreground">–</span>
        <TimeField value={to} label="Cut until" placeholder="0:15.5" onChange={setTo} />
        {canListen && (
          <Button type="button" variant="ghost" size="sm" disabled={!ready} onClick={() => onListen(from!, to!)}>
            <Headphones /> Listen
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={!ready || busy} onClick={() => void add()}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add cut
        </Button>
      </div>
      <p className={message?.error || problem ? "text-13 text-destructive-hover" : "text-13 text-muted-foreground"} role="status">
        {problem ??
          message?.text ??
          "Times in the raw recording. Each end moves into the nearest pause (within 0.6 s), so no word is clipped."}
      </p>
    </div>
  );
}
