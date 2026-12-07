"use client";

import { useState } from "react";
import { AutosaveBar } from "@/components/autosave-bar";
import { PlateTiming, type PlateAt } from "@/components/edit-panel/plate-timing";
import { SpeakerFields, filmHospital } from "@/components/new-edit/speaker-fields";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { toRaw } from "@/lib/client/time";
import type { Edit } from "@/lib/edits";
import type { Speaker } from "@/lib/plan/types";
import type { Timeline } from "@/lib/render/timeline";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The doctor's details on the name plate and when it shows; saves by itself. Used in the Film and On-screen text tabs. */
export function NamePlateEditor({ edit, save }: Props) {
  // Rebuilt in a fixed key order: the database may hand the object back as { to, from }.
  const stored = (edit.settings as { plate?: PlateAt | null }).plate;
  const savedPlate: PlateAt | null = stored ? { from: stored.from, to: stored.to } : null;
  const [opened] = useState(() => ({ speaker: edit.speaker, hospital: edit.hospital ?? "", plate: savedPlate }));
  const [speaker, setSpeaker] = useState<Speaker>(edit.speaker);
  const [chosen, setChosen] = useState(edit.hospital ?? "");
  const [plate, setPlate] = useState<PlateAt | null>(savedPlate);
  const hospital = filmHospital(speaker, chosen);
  const timeline = edit.timeline as Timeline | null;
  // Where the plate is now, in raw-recording time (what the editor sees in the planning document).
  // BG cut shows its own name strip where the name plate would be; its times are edited here the same way.
  const shownAt = timeline?.plate ?? timeline?.strip ?? null;
  const current = shownAt ? { from: round1(toRaw(timeline!.segments, shownAt.start)), to: round1(toRaw(timeline!.segments, shownAt.end)) } : null;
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
        <SpeakerFields speaker={speaker} chosen={chosen} onSpeaker={setSpeaker} onChoose={setChosen} />
        <PlateTiming at={plate} automatic={current} onChange={setPlate} />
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
