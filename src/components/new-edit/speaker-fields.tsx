"use client";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HOSPITALS, findHospital, hospitalName } from "@/lib/brand/hospitals";
import type { Speaker } from "@/lib/plan/types";

type Props = {
  speaker: Speaker;
  /** Hospital picked by hand; only asked for when the hospital line names none of the hospitals. */
  chosen: string;
  onSpeaker: (s: Speaker) => void;
  onChoose: (h: string) => void;
};

const FIELDS: { key: keyof Speaker; label: string; placeholder: string; optional?: boolean }[] = [
  { key: "name", label: "Name", placeholder: "Dr Vivek Mahajan" },
  { key: "designation", label: "Designation", placeholder: "Consultant - Interventional Cardiology" },
  { key: "regNo", label: "Registration number", placeholder: "2004031683", optional: true },
  { key: "organisation", label: "Hospital", placeholder: "Fortis Hospital, Kalyan" },
];

/** The hospital whose logo and end screen the film uses: named in the hospital line, else picked by hand. */
export const filmHospital = (speaker: Speaker, chosen: string) => findHospital(speaker.organisation) ?? chosen;

/** The name plate's lines. The hospital line also picks the logo and end screen. */
export function SpeakerFields({ speaker, chosen, onSpeaker, onChoose }: Props) {
  const found = findHospital(speaker.organisation);
  return (
    <div className="grid gap-4 @c2:grid-cols-2">
      {FIELDS.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          htmlFor={`sp-${f.key}`}
          optional={f.optional}
          hint={f.key === "organisation" ? (found ? `Logo and end screen: ${hospitalName(found)}.` : "Shown on the name plate; it also picks the logo and end screen.") : undefined}
        >
          <Input
            id={`sp-${f.key}`}
            value={speaker[f.key] ?? ""}
            placeholder={f.placeholder}
            onChange={(e) => onSpeaker({ ...speaker, [f.key]: e.target.value || null })}
          />
        </Field>
      ))}
      {!found && (
        <Field label="Logo and end screen" htmlFor="sp-hospital" hint="The hospital line doesn’t name one of the hospitals, so choose whose logo and end screen to use." className="@c2:col-span-2">
          <Select value={chosen} onValueChange={onChoose}>
            <SelectTrigger id="sp-hospital" className="@c2:max-w-[384px]">
              <SelectValue placeholder="Choose the hospital">{chosen ? hospitalName(chosen) : null}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {HOSPITALS.map((h) => (
                <SelectItem key={h.id} value={h.id}>
                  {h.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  );
}
