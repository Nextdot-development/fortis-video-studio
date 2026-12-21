"use client";

import { useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import { clock } from "@/lib/client/time";
import type { Edit } from "@/lib/edits";
import { toFinal } from "@/lib/render/myth";
import type { Timeline } from "@/lib/render/timeline";

/** BG cut: whether the doctor is zoomed in on now and then, and when (zooms.ts). */
export function ZoomCard({ edit, save }: { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> }) {
  const timeline = edit.timeline as Timeline | null;
  const [on, setOn] = useInstantToggle((edit.settings as { zooms?: boolean } | null)?.zooms !== false, useCallback((v: boolean) => save({ settings: { zooms: v } }), [save]));
  const at = (t: number) => clock(toFinal(timeline?.myth?.cards ?? [], t), false);
  const zooms = timeline?.zooms ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Zoom in on the doctor</CardTitle>
        <CardDescription>
          A slow zoom over the first sentence, then now and then the doctor closer for a few seconds, coming in on a light flash. Never while b-roll shows.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex items-center gap-2">
          <Switch id="zooms" checked={on} onCheckedChange={setOn} />
          <Label htmlFor="zooms">Zoom in and out</Label>
        </div>
        {on && timeline && (
          <p className="text-13 text-muted-foreground tabular-nums">
            {zooms.length ? `In the film: ${zooms.map((z) => `${at(z.start)}–${at(z.end)}${z.push ? " (slow)" : ""}`).join(", ")}.` : "No moment is long enough in this film: the doctor has to be on screen without b-roll for a few seconds."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
