"use client";

import { useState } from "react";
import { Check, Pencil } from "lucide-react";
import { NamePlateEditor } from "@/components/edit-panel/name-plate-editor";
import { ThumbnailCard } from "@/components/edit-panel/thumbnail-card";
import { TranscriptCard } from "@/components/edit-panel/transcript-card";
import { RecordingParts } from "@/components/edit-panel/recording-parts";
import { RangeCard } from "@/components/edit-panel/range-card";
import { PartCard } from "@/components/edit-panel/part-card";
import { PatientCard } from "@/components/edit-panel/patient-card";
import { isGuard, isPatientSpeaks } from "@/lib/edit-kinds";
import { patientSettings } from "@/lib/patient";
import { EditRenderCard } from "@/components/edit-render-card";
import { PlanSummary } from "@/components/new-edit/plan-summary";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FullEdit } from "@/hooks/use-edit";
import type { Edit } from "@/lib/edits";
import { cn } from "@/lib/utils";
import { HOSPITALS, hospitalName } from "@/lib/brand/hospitals";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { clock } from "@/lib/client/time";
import { CANVAS, FILM_MIN, filmFps, rateValue } from "@/lib/render/settings";
import { CheckCircle2 } from "lucide-react";
import { useHospitals } from "@/hooks/use-hospitals";

type Props = { edit: FullEdit; onChanged: () => void; save: (patch: Partial<Edit>) => Promise<true | string> };

/** Types whose subtitles are what is said (Myth vs Fact has them in the Questions tab). */
const SPOKEN_SUBTITLES = new Set(["bg-cut", "testimonial", "testimonial-long", "testimonial-doctor-long"]);

export function FilmTab({ edit, onChanged, save }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  const rec = edit.recording;
  const s = edit.speaker;
  const [editingPlate, setEditingPlate] = useState(false);
  const [editingParts, setEditingParts] = useState(false);
  const guard = isGuard(edit.kind);
  const locked = edit.status === "rendering" || edit.status === "preparing";
  return (
    <div className="flex flex-col gap-6">
      <EditRenderCard edit={edit} onChanged={onChanged} />
      <div className="grid gap-6 @c2:grid-cols-2">
        <Card className={cn(editingParts && "@c2:col-span-2")}>
          <CardHeader>
            <CardTitle>Recording</CardTitle>
            {rec?.path && !editingParts && (
              <CardAction>
                <Button variant="ghost" size="sm" onClick={() => setEditingParts(true)} disabled={locked}>
                  <Pencil /> Change parts
                </Button>
              </CardAction>
            )}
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
                {/* The files it is made of: removed, added or put in another order, then joined again. */}
                <RecordingParts key={`${rec.id}-${rec.parts?.length ?? 0}`} edit={edit} onChanged={onChanged} editing={editingParts} onDone={() => setEditingParts(false)} />
                {rec.deleted_at && <p className="mt-1 text-13 text-muted-foreground">The raw file was deleted earlier (older versions removed it after the film was downloaded).</p>}
              </>
            ) : (
              <p className="text-muted-foreground">Not ready yet.</p>
            )}
          </CardContent>
        </Card>
        <Card className={cn(editingPlate && "@c2:col-span-2")}>
          <CardHeader>
            <CardTitle>{guard ? "Hospital" : isPatientSpeaks(edit.kind) ? "Patient" : "Name plate"}</CardTitle>
            {!guard && <CardAction>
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
            </CardAction>}
          </CardHeader>
          <CardContent className="text-sm">
            {editingPlate ? (
              <NamePlateEditor edit={edit} save={save} />
            ) : (
              <>
                {!guard && <p className="font-medium">{s.name ?? "No name yet."}</p>}
                {edit.kind === "testimonial" && <p className="text-13 text-muted-foreground">Never shown in the film; taken out of the subtitles.</p>}
                {edit.kind === "testimonial-long" && (
                  <p className="text-13 text-muted-foreground">{patientSettings(edit.settings).show ? "Shown on the patient's card." : "Kept out of the film unless the patient agreed (below)."}</p>
                )}
                {[s.designation, s.regNo && `Reg. No. ${s.regNo}`, s.organisation].filter(Boolean).map((line) => (
                  <p key={line as string}>{line}</p>
                ))}
                {edit.hospital && !guard ? (
                  <p className="mt-2 text-13 text-muted-foreground">Logo and end screen: {hospitalName(edit.hospital)}</p>
                ) : (
                  // No hospital yet (it may be left for later): chosen right here, so the film can be made.
                  <div className="mt-3 flex flex-col gap-1.5">
                    {edit.hospital ? <p className="text-13 text-muted-foreground">The logo, the end screen and the name in the standard first line.</p> : <p className="text-13 text-warn">Choose the hospital to make the film: it picks the logo and end {isPatientSpeaks(edit.kind) ? "card" : "screen"}.</p>}
                    <Select value={edit.hospital ?? ""} disabled={locked} onValueChange={(v) => void save({ hospital: v })}>
                      <SelectTrigger aria-label="Hospital" className="w-full max-w-80">
                        <SelectValue placeholder="Choose the hospital" />
                      </SelectTrigger>
                      <SelectContent>
                        {HOSPITALS.map((h) => (
                          <SelectItem key={h.id} value={h.id}>
                            {h.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
      {!guard && <RangeCard edit={edit} save={save} />}
      <ThumbnailCard edit={edit} onChanged={onChanged} />
      {edit.kind === "testimonial-doctor" && <PartCard edit={edit} save={save} />}
      {edit.kind === "testimonial-long" && <PatientCard edit={edit} save={save} />}
      {/* Subtitles made from what is said: shown to be read through, corrected, or put in another language. */}
      {SPOKEN_SUBTITLES.has(edit.kind ?? "") && <TranscriptCard edit={edit} onChanged={onChanged} />}
      {edit.kind !== "bg-cut" &&
        edit.plan && (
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
  const small = width !== null && height !== null && Math.min(width, height) < FILM_MIN.side;
  return (
    <div className="mt-2 text-13">
      <p className="flex items-center gap-1.5 tabular-nums">
        <CheckCircle2 className="size-3.5 text-ok" aria-hidden />
        Film: {w}×{h} · {shown} fps
      </p>
      {small && <p className="text-warn">The recording is smaller than {FILM_MIN.side}p, so it is enlarged and will look softer.</p>}
    </div>
  );
}
