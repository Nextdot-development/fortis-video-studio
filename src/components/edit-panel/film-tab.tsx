"use client";

import { useState } from "react";
import { Check, Pencil } from "lucide-react";
import { NamePlateEditor } from "@/components/edit-panel/name-plate-editor";
import { ThumbnailCard } from "@/components/edit-panel/thumbnail-card";
import { EditRenderCard } from "@/components/edit-render-card";
import { PlanSummary } from "@/components/new-edit/plan-summary";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FullEdit } from "@/hooks/use-edit";
import type { Edit } from "@/lib/edits";
import { cn } from "@/lib/utils";
import { hospitalName } from "@/lib/brand/hospitals";
import { clock } from "@/lib/client/time";
import { CANVAS, FILM_MIN, filmFps, rateValue } from "@/lib/render/settings";
import { CheckCircle2 } from "lucide-react";

type Props = { edit: FullEdit; onChanged: () => void; save: (patch: Partial<Edit>) => Promise<true | string> };

export function FilmTab({ edit, onChanged, save }: Props) {
  const rec = edit.recording;
  const s = edit.speaker;
  const [editingPlate, setEditingPlate] = useState(false);
  const locked = edit.status === "rendering" || edit.status === "preparing";
  return (
    <div className="flex flex-col gap-6">
      <EditRenderCard edit={edit} onChanged={onChanged} />
      <div className="grid gap-6 @c2:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recording</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {rec ? (
              <>
                <p className="truncate font-medium">{rec.original_name}</p>
                <p className="mt-1 text-13 text-muted-foreground tabular-nums">
                  {edit.format === "short" ? "Short (vertical)" : "Long video (horizontal)"} · {rec.width}×{rec.height} · {Math.round((rec.fps ?? 0) * 100) / 100} fps ·{" "}
                  {clock(rec.duration ?? 0, false)}
                </p>
                <FilmSpec format={edit.format ?? "long"} width={rec.width} height={rec.height} fps={rec.fps} />
                {rec.deleted_at && <p className="mt-1 text-13 text-muted-foreground">The raw file was deleted earlier (older versions removed it after the film was downloaded).</p>}
              </>
            ) : (
              <p className="text-muted-foreground">Not ready yet.</p>
            )}
          </CardContent>
        </Card>
        <Card className={cn(editingPlate && "@c2:col-span-2")}>
          <CardHeader>
            <CardTitle>Name plate</CardTitle>
            <CardAction>
              <Button variant={editingPlate ? "outline" : "ghost"} size="sm" onClick={() => setEditingPlate((v) => !v)} disabled={locked && !editingPlate}>
                {editingPlate ? (
                  <>
                    <Check /> Done
                  </>
                ) : (
                  <>
                    <Pencil /> Edit
                  </>
                )}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="text-sm">
            {editingPlate ? (
              <NamePlateEditor edit={edit} save={save} />
            ) : (
              <>
                <p className="font-medium">{s.name ?? "No name yet."}</p>
                {[s.designation, s.regNo && `Reg. No. ${s.regNo}`, s.organisation].filter(Boolean).map((line) => (
                  <p key={line as string}>{line}</p>
                ))}
                {edit.hospital && <p className="mt-2 text-13 text-muted-foreground">Logo and end screen: {hospitalName(edit.hospital)}</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
      <ThumbnailCard edit={edit} onChanged={onChanged} />
      {edit.plan && (
        <Card>
          <CardHeader>
            <CardTitle>Planning document</CardTitle>
          </CardHeader>
          <CardContent>
            <PlanSummary plan={edit.plan} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** What the film comes out at: always 1080p or more and 30 fps or more, whatever the recording was. */
function FilmSpec({ format, width, height, fps }: { format: "short" | "long"; width: number | null; height: number | null; fps: number | null }) {
  const { w, h } = CANVAS[format];
  const out = rateValue(filmFps(fps ?? 0));
  const shown = Math.round(out * 100) / 100;
  const raised = fps !== null && fps < FILM_MIN.fps - 0.01;
  const small = width !== null && height !== null && Math.min(width, height) < FILM_MIN.side;
  return (
    <div className="mt-2 text-13">
      <p className="flex items-center gap-1.5 tabular-nums">
        <CheckCircle2 className="size-3.5 text-ok" aria-hidden />
        Film: {w}×{h} · {shown} fps
      </p>
      {raised && <p className="text-muted-foreground">Recorded at {Math.round(fps! * 100) / 100} fps; frames are repeated to reach {FILM_MIN.fps} fps.</p>}
      {small && <p className="text-warn">The recording is smaller than {FILM_MIN.side}p, so it is enlarged and will look softer.</p>}
    </div>
  );
}
