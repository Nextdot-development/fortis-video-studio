"use client";

import { useCallback, useState } from "react";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import type { Edit } from "@/lib/edits";
import { patientCardLines, patientSettings, type PatientSettings } from "@/lib/patient";

/**
 * Long patient testimonial: whether the patient agreed to be named and seen (off by default: their name is kept out
 * and their face blurred), and the card at the bottom left: where they are from and the doctor who treated them.
 */
export function PatientCard({ edit, save }: { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> }) {
  const current = patientSettings(edit.settings);
  const [from, setFrom] = useState(current.from);
  const [doctor, setDoctor] = useState(current.doctor);
  const [busy, setBusy] = useState(false);
  const locked = edit.status === "rendering" || edit.status === "preparing";

  const store = async (patch: Partial<PatientSettings>) => {
    setBusy(true);
    const r = await save({ settings: { patient: { ...current, ...patch } } });
    setBusy(false);
    if (r !== true) toast.error(r);
  };
  // Flips at once; saved in the background.
  const [show, setShow] = useInstantToggle(
    current.show,
    useCallback((on: boolean) => save({ settings: { patient: { ...patientSettings(edit.settings), show: on } } }), [save, edit.settings]),
  );
  const card = patientCardLines(edit.speaker.name, { ...current, show, from, doctor });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Patient’s card</CardTitle>
        <CardDescription>Shown at the bottom left from 1.3 s to 9 s.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="flex items-center gap-2">
          <Switch id="patient-show" checked={show} disabled={locked} onCheckedChange={setShow} />
          <Label htmlFor="patient-show">The patient agreed to be named and seen</Label>
        </div>
        <p className="text-13 text-muted-foreground">
          {show ? "Their name is on the card and in the subtitles; their face is not blurred." : "Their name is kept out of the card, the subtitles and the sound, and their face is blurred."}
        </p>
        <div className="grid gap-4 @c2:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="patient-from">From</Label>
            <Input id="patient-from" value={from} placeholder="Sierra Leone" disabled={busy || locked} onChange={(e) => setFrom(e.target.value)} onBlur={() => from.trim() !== current.from && void store({ from })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="patient-doctor">Treated by</Label>
            <Input id="patient-doctor" value={doctor} placeholder="Dr Jayesh Sardhara" disabled={busy || locked} onChange={(e) => setDoctor(e.target.value)} onBlur={() => doctor.trim() !== current.doctor && void store({ doctor })} />
          </div>
        </div>
        {/* What the card will say, line by line. */}
        <div className="rounded-md border bg-white px-4 py-2 text-center text-black">
          {card.name || card.lines.length ? (
            <>
              {card.name && <p className="text-lg">{card.name}</p>}
              {card.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </>
          ) : (
            <p className="text-muted-foreground">No card: add where the patient is from or who treated them.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
