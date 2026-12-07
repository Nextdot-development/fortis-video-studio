"use client";

import { useCallback, useMemo } from "react";
import { ImageOff } from "lucide-react";
import { toast } from "sonner";
import { BrollSlideCard } from "@/components/edit-panel/broll-slide-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { FullEdit } from "@/hooks/use-edit";
import type { FileRef } from "@/lib/prepare";
import type { BrollFrame } from "@/lib/render/settings";
import { toRaw, type Timeline } from "@/lib/render/timeline";
import type { PlateAt } from "@/components/edit-panel/plate-timing";

type Props = { edit: FullEdit; send: (url: string, method: string, body?: unknown) => Promise<true | string> };

export function BrollTab({ edit, send }: Props) {
  const timeline = edit.timeline as Timeline | null;

  const slides = useMemo(() => {
    const seen = new Map<number, { number: number; label: string | null; popup: boolean; context: string; planned: PlateAt | null }>();
    for (const b of edit.plan?.blocks ?? []) {
      // Where the plan puts each slide (recording seconds): its own times, else its share of the row's time.
      const untimed = b.slides.filter((s) => s.from === null);
      const end = b.to ?? b.from + 3;
      for (const s of b.slides) {
        if (seen.has(s.number)) continue;
        const k = untimed.indexOf(s);
        const part = (end - b.from) / Math.max(1, untimed.length);
        const planned = s.from !== null && s.to !== null ? { from: s.from, to: s.to } : { from: round1(b.from + k * part), to: round1(b.from + (k + 1) * part) };
        seen.set(s.number, { number: s.number, label: s.label, popup: s.popup, context: b.titleCard ?? b.text, planned });
      }
    }
    for (const b of edit.brolls) if (!seen.has(b.slide)) seen.set(b.slide, { number: b.slide, label: null, popup: false, context: "", planned: null });
    return [...seen.values()].sort((a, b) => a.number - b.number);
  }, [edit.plan, edit.brolls]);

  // A frame of the doctor as the backdrop, so an inset clip is seen in place.
  const t = timeline?.segments[0] ? (timeline.segments[0].from + timeline.segments[0].to) / 2 : 1;
  const background = `/api/edits/${edit.id}/frame?t=${t.toFixed(2)}`;

  const saveFrame = useCallback((slide: number, frame: BrollFrame & { at: PlateAt | null }) => send(`/api/edits/${edit.id}/brolls/${slide}`, "PATCH", { settings: frame }), [edit.id, send]);
  const replace = useCallback(
    async (slide: number, file: FileRef) => {
      const result = await send(`/api/edits/${edit.id}/brolls`, "POST", { slide, file });
      if (result === true) toast.success(`Added the b-roll for slide ${slide}.`);
      else toast.error(result);
      return result === true;
    },
    [edit.id, send],
  );
  const remove = useCallback(
    async (slide: number) => {
      const result = await send(`/api/edits/${edit.id}/brolls/${slide}`, "DELETE");
      if (result === true) toast.success(`Removed the b-roll for slide ${slide}.`);
      else toast.error(result);
    },
    [edit.id, send],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>B-roll</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!edit.format ? (
          <p className="text-sm text-muted-foreground">B-roll can be framed once the recording is prepared.</p>
        ) : !slides.length ? (
          <EmptyState icon={ImageOff} title="No b-roll slides" description="The planning document has no slides. Add a slide number to a panel in On-screen text to give it b-roll." />
        ) : (
          slides.map((s) => {
            const broll = edit.brolls.find((b) => b.slide === s.number) ?? null;
            const w = timeline?.brolls.find((b) => b.slide === s.number);
            const shownAt = w && timeline ? { from: Math.round(toRaw(timeline.segments, w.start) * 10) / 10, to: Math.round(toRaw(timeline.segments, w.end) * 10) / 10 } : null;
            return (
              <BrollSlideCard
                key={`${s.number}-${broll?.id ?? "none"}`}
                slide={s}
                broll={broll}
                format={edit.format!}
                background={background}
                rendered={edit.status === "done"}
                shownAt={shownAt}
                cue={w?.cue ?? null}
                planned={s.planned ?? (timeline?.segments[0] ? { from: Math.round(timeline.segments[0].from + 1), to: Math.round(timeline.segments[0].from + 4) } : null)}
                note={noteFor(s.number, timeline?.warnings ?? [])}
                onSaveFrame={saveFrame}
                onReplace={replace}
                onRemove={remove}
              />
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * What the timeline says about one slide's video, in plain words: why it is not in the film (`left`), or why it was
 * shortened.
 */
function noteFor(slide: number, warnings: string[]): { text: string; left: boolean } | null {
  const w = warnings.find((x) => new RegExp(String.raw`\bslides? ${slide}\b|\bslide ${slide}'s`, "i").test(x));
  if (!w) return null;
  if (/name plate/i.test(w) && /left out/i.test(w)) return { text: "The doctor's name card is on screen at that time. Choose a time before or after it.", left: true };
  if (/name plate/i.test(w)) return { text: "Made a little shorter so the doctor's name card is not covered.", left: false };
  if (/cut part/i.test(w)) return { text: "That part of the recording is cut out of the film. Choose a time in the part that is kept.", left: true };
  if (/same clip/i.test(w)) return { text: "This is the same video as an earlier slide, and each video is shown only once.", left: true };
  if (/only [\d.]+ s/i.test(w)) return { text: "The video is shorter than the time you set, so it ends when the video ends.", left: false };
  return null;
}
