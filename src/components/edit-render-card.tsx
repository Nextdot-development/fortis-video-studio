"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { FullEdit } from "@/hooks/use-edit";
import type { Timeline } from "@/lib/render/timeline";

type Props = { edit: FullEdit; onChanged: () => void };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function EditRenderCard({ edit, onChanged }: Props) {
  const [reworking, setReworking] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  // A new address for every render, so the browser never mixes pieces of an older film into the player.
  const filmUrl = `/api/edits/${edit.id}/film?inline=1&v=${encodeURIComponent(edit.updated_at)}`;
  const timeline = edit.timeline as Timeline | null;
  const rendering = edit.status === "rendering";
  const done = edit.status === "done" && !!edit.film_path;

  /** Recalculates cuts, text and b-roll timing from the planning document with the current rules (hand-made cut changes stay). */
  async function rework() {
    setReworking(true);
    const res = await fetch(`/api/edits/${edit.id}/timeline`, { method: "POST" });
    setReworking(false);
    if (res.ok) toast.success("Reworked the timing from the planning document.");
    else toast.error((await res.json()).error ?? "The edit could not be reworked. Try again.");
    onChanged();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Film</CardTitle>
        <CardDescription>
          {timeline?.guard
            ? `${Math.round(timeline.duration)} s of the ceremony in ${plural(timeline.segments.length, "clip")} with ${plural(timeline.captions?.length ?? 0, "line")} of tribute and music, then the end screen.`
            : timeline?.phrases
            ? `${timeline.myth ? "The poster, then " : ""}${Math.round(timeline.duration)} s of the doctor in ${plural(timeline.segments.length, "part")} with word-by-word captions, ${timeline.brolls.length} b-roll behind the doctor${timeline.plate ? ", the name plate" : ""}, then the end screen.`
            : timeline?.myth
              ? `The intro and title, ${plural(timeline.myth.cards.filter((c) => c.kind === "question").length, "question card")}, ${Math.round(timeline.duration)} s of the doctor's answers with subtitles, ${timeline.brolls.length} b-roll, then the end screen.`
              : timeline
                ? `${Math.round(timeline.duration)} s of the doctor in ${plural(timeline.segments.length, "part")}, ${plural(timeline.panels.length, "text panel")}, ${timeline.brolls.length} b-roll${timeline.plate ? ", the name plate" : ""}, then the end screen.`
                : "The edit is worked out when the recording is ready."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rendering && (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin text-muted-foreground" /> {edit.message ?? "Rendering"}
              <span className="text-muted-foreground tabular-nums">{Math.round(edit.progress * 100)}%</span>
            </p>
            <Progress value={Math.max(2, edit.progress * 100)} aria-label="Rendering" />
          </div>
        )}

        {done && (
          <video
            key={edit.updated_at}
            src={filmUrl}
            controls
            preload="metadata"
            onError={(e) => setPlayError(e.currentTarget.error?.message || `The browser could not play the film (error ${e.currentTarget.error?.code ?? "?"}).`)}
            className={edit.format === "short" ? "mx-auto max-h-[70vh] rounded-lg bg-black" : "w-full rounded-lg bg-black"}
          />
        )}
        {playError && (
          <Alert
            variant="error"
            title="The film did not play here"
            action={
              <Button variant="outline" size="sm" asChild>
                <a href={filmUrl} target="_blank" rel="noreferrer">
                  Open the film
                </a>
              </Button>
            }
          >
            {playError.replace(/\.?$/, ".")} Open it in its own tab, or download it.
          </Alert>
        )}

        {timeline && !timeline.guard && !rendering && (
          <Button variant="outline" size="sm" onClick={rework} disabled={reworking}>
            {reworking ? <Loader2 className="animate-spin" /> : <RefreshCw />} Rework from planning document
          </Button>
        )}
        {edit.film_downloaded_at && (
          <p className="text-13 text-muted-foreground">
            Downloaded. The raw recording is kept until you delete this edit.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
