"use client";

import { useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import type { Edit } from "@/lib/edits";

/** Subtitles of what the doctor says, on or off (Myth vs Fact). */
export function SubtitlesCard({ edit, save }: { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> }) {
  const saved = (edit.settings as { subtitles?: boolean }).subtitles !== false;
  const [on, toggle] = useInstantToggle(saved, useCallback((v: boolean) => save({ settings: { subtitles: v } }), [save]));
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-4">
        <Label htmlFor="show-subtitles">Show the transcript on the video</Label>
        <Switch id="show-subtitles" checked={on} onCheckedChange={toggle} disabled={edit.status === "rendering"} />
      </CardContent>
    </Card>
  );
}
