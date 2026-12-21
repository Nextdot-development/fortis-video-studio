"use client";

import { useRef } from "react";
import { Field } from "@/components/ui/field";
import { DoctorInput } from "@/components/new-edit/doctor-name-input";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HOSPITALS, findHospital, hospitalName } from "@/lib/brand/hospitals";
import { completedFrom, doctorWithRegNo, filledFrom, sameDoctorAt, withoutDoctor } from "@/lib/brand/doctor-fill";
import { doctorNamed, type Doctor } from "@/lib/brand/doctor-match";
import type { Speaker } from "@/lib/plan/types";
import { useDoctors } from "@/hooks/use-doctors";
import { useHospitals } from "@/hooks/use-hospitals";

type Props = {
  speaker: Speaker;
  /** Hospital picked by hand; only asked for when the hospital line names none of the hospitals. */
  chosen: string;
  onSpeaker: (s: Speaker) => void;
  onChoose: (h: string) => void;
  /** Patient testimonial: the patient's name (never shown) and the hospital only. */
  patient?: boolean;
  /**
   * No hospital from a planning document (none added, or it names none): the hospital is chosen from the list, which
   * also writes it on the name plate, instead of typed.
   */
  pickHospital?: boolean;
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
export function SpeakerFields({ speaker, chosen, onSpeaker, onChoose, patient = false, pickHospital = false }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  const found = findHospital(speaker.organisation);
  const picked = found ?? (chosen || "");
  const { doctors } = useDoctors();
  const list = doctors ?? [];
  /** What the last filling came from, and whether it gave the hospital: only that is taken back with the doctor. */
  const filled = useRef<{ by: "name" | "regNo"; hospital: boolean } | null>(null);

  const choose = (id: string) => {
    onChoose(id);
    filled.current = filled.current && { ...filled.current, hospital: false };
    // The doctor is listed there too: as listed there.
    const there = patient ? null : sameDoctorAt(list, speaker.name, id);
    const here = there && doctorNamed(speaker.name ?? "", list, (picked || null) as Doctor["hospital"]);
    const designation = there && (!speaker.designation || speaker.designation === here?.designation) ? there.designation || speaker.designation : speaker.designation;
    onSpeaker({ ...speaker, designation, organisation: hospitalName(id) });
  };
  /** Everything from a doctor picked in either box, or named by their whole registration number. */
  const pick = (d: Doctor, by: "name" | "regNo", typed = speaker) => {
    filled.current = { by, hospital: !!d.hospital && (d.hospital !== picked || !!filled.current?.hospital) };
    if (d.hospital) onChoose(d.hospital);
    onSpeaker(filledFrom(typed, d));
  };
  /** The name plate without the doctor it was filled from. */
  const emptied = (d: Doctor | null): Speaker => {
    if (!d) return speaker;
    const gave = !!filled.current?.hospital;
    if (gave) onChoose("");
    filled.current = null;
    return withoutDoctor(speaker, d, gave);
  };
  const typeName = (name: string) => {
    const hospital = (picked || null) as Doctor["hospital"];
    const was = speaker.name ? doctorNamed(speaker.name, list, hospital) : null;
    const now = doctorNamed(name, list, hospital);
    // Another name than the doctor's: their details go with it.
    const rest = { ...(was && was.id !== now?.id ? emptied(was) : speaker), name: name || null };
    if (!now) return onSpeaker(rest);
    if (now.hospital && !findHospital(rest.organisation) && (!chosen || rest.organisation !== speaker.organisation)) {
      filled.current = { by: "name", hospital: true };
      onChoose(now.hospital);
    }
    onSpeaker(completedFrom(rest, now));
  };
  const typeRegNo = (regNo: string) => {
    const now = doctorWithRegNo(list, regNo, picked || null);
    // Filled from the number, and it is another number now.
    const was = filled.current?.by === "regNo" ? doctorWithRegNo(list, speaker.regNo ?? "", picked || null) : null;
    const rest = was && was.id !== now?.id ? { ...emptied(was), name: speaker.name === was.name ? null : speaker.name } : speaker;
    // A name already there is only completed when it is this doctor's.
    if (now && (!rest.name || doctorNamed(rest.name, [now]))) return pick(now, "regNo", { ...rest, regNo });
    onSpeaker({ ...rest, regNo: regNo || null });
  };
  const fields = patient
    ? // Patient testimonial: both optional (the hospital can be chosen later, before the film is made).
      FIELDS.filter((f) => f.key === "name" || f.key === "organisation").map((f) =>
        f.key === "name" ? { ...f, label: "Patient's name", placeholder: "Reshmi Dhyani", optional: true } : { ...f, optional: true },
      )
    : FIELDS;
  return (
    <div className="grid gap-4 @c2:grid-cols-2">
      {fields.map((f) =>
        f.key === "organisation" && pickHospital ? (
          <Field
            key={f.key}
            label="Hospital"
            htmlFor="sp-hospital"
            optional={f.optional}
          >
            <Select value={picked} onValueChange={choose}>
              <SelectTrigger id="sp-hospital" className="w-full">
                <SelectValue placeholder="Choose the hospital">{picked ? hospitalName(picked) : null}</SelectValue>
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
        ) : (
          <Field
            key={f.key}
            label={f.label}
            htmlFor={`sp-${f.key}`}
            optional={f.optional}
            hint={patient && f.key === "name" ? "Never shown. It is taken out of the subtitles wherever the patient says it." : undefined}
          >
            {(f.key === "name" || f.key === "regNo") && !patient ? (
              // The doctors from the Brand page are offered as either is typed; choosing one fills the other lines too.
              <DoctorInput
                id={`sp-${f.key}`}
                by={f.key}
                value={speaker[f.key] ?? ""}
                hospital={picked || null}
                placeholder={f.placeholder}
                onChange={f.key === "name" ? typeName : typeRegNo}
                onPick={(d) => pick(d, f.key as "name" | "regNo")}
              />
            ) : (
              <Input id={`sp-${f.key}`} value={speaker[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => onSpeaker({ ...speaker, [f.key]: e.target.value || null })} />
            )}
          </Field>
        ),
      )}
      {!found && !pickHospital && (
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
