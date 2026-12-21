"use client";
import { isPatientSpeaks } from "@/lib/edit-kinds";

import { useState } from "react";
import { AutosaveBar } from "@/components/autosave-bar";
import { PlateTiming, type PlateAt } from "@/components/edit-panel/plate-timing";
import { SpeakerFields, filmHospital } from "@/components/new-edit/speaker-fields";
import { findHospital } from "@/lib/brand/hospitals";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { toRaw } from "@/lib/client/time";
import type { Edit } from "@/lib/edits";
import type { Speaker } from "@/lib/plan/types";
import type { Timeline } from "@/lib/render/timeline";
import { useHospitals } from "@/hooks/use-hospitals";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The doctor's details on the name plate and when it shows; saves by itself. Used in the Film and On-screen text tabs. */
export function NamePlateEditor({ edit, save }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  // Rebuilt in a fixed key order: the database may hand the object back as { to, from }.
  const stored = (edit.settings as { plate?: PlateAt | null }).plate;
  const savedPlate: PlateAt | null = stored ? { from: stored.from, to: stored.to } : null;
  const [opened] = useState(() => ({ speaker: edit.speaker, hospital: edit.hospital ?? "", plate: savedPlate }));
  const [speaker, setSpeaker] = useState<Speaker>(edit.speaker);
  const [chosen, setChosen] = useState(edit.hospital ?? "");
  const [plate, setPlate] = useState<PlateAt | null>(savedPlate);
  const hospital = filmHospital(speaker, chosen);
  const patient = isPatientSpeaks(edit.kind);
  const timeline = edit.timeline as Timeline | null;
  // Where the plate is now, in raw-recording time (what the editor sees in the planning document).
  const current = timeline?.plate ? { from: round1(toRaw(timeline.segments, timeline.plate.start)), to: round1(toRaw(timeline.segments, timeline.plate.end)) } : null;
  const auto = useAutosave({
    value: { speaker, hospital, plate },
    saved: { speaker: edit.speaker, hospital: edit.hospital ?? "", plate: savedPlate },
    save: (v) => {
      if (v.plate && v.plate.to <= v.plate.from) return Promise.resolve("The name plate ends before it starts. Fix its times to save.");
      return save({ speaker: v.speaker, hospital: v.hospital || null, settings: { plate: v.plate } });
    },
  });
  return (
    <>
      <div className="flex flex-col gap-6">
        {/* Patient testimonials: the patient's name (never shown) and the hospital; they have no name plate. */}
        <SpeakerFields
          speaker={speaker}
          chosen={chosen}
          onSpeaker={setSpeaker}
          onChoose={setChosen}
          patient={patient}
          // No planning document, or one that names no hospital: the hospital is chosen from the list.
          pickHospital={!edit.plan || (!edit.plan.hospital && !findHospital(edit.plan.speaker.organisation))}
        />
        {!patient && <PlateTiming at={plate} automatic={current} onChange={setPlate} />}
      </div>
      <AutosaveBar
        state={auto}
        rendered={edit.status === "done"}
        resetLabel="Undo my changes"
        onReset={() => {
          setSpeaker(opened.speaker);
          setChosen(opened.hospital);
          setPlate(opened.plate);
        }}
      />
    </>
  );
}
