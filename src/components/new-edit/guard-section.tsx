"use client";

import { FormSection } from "@/components/new-edit/form-section";
import { Field } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HOSPITALS, hospitalName } from "@/lib/brand/hospitals";
import { defaultGuardLines } from "@/lib/render/guard";

/** The lines as typed, one per row; null until they are changed (the sample's words, with the hospital's name). */
export const guardLines = (typed: string | null) => (typed === null ? null : typed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));

type Props = { hospital: string; onHospital: (id: string) => void; lines: string | null; onLines: (text: string | null) => void };

/** Guard of Honour: the hospital and the lines of tribute. */
export function GuardSection({ hospital, onHospital, lines, onLines }: Props) {
  return (
    <FormSection label="3. Hospital and tribute">
      <Field label="Hospital" htmlFor="guard-hospital" hint="Picks the logo and end screen, and is named in the first line.">
        <Select value={hospital} onValueChange={onHospital}>
          <SelectTrigger id="guard-hospital" className="w-full @c2:max-w-[384px]">
            <SelectValue placeholder="Choose the hospital">{hospital ? hospitalName(hospital) : null}</SelectValue>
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
      <Field label="Lines of tribute" htmlFor="guard-lines" hint="One line on screen per row, in order. Change the words, remove rows, or leave them as they are.">
        <Textarea
          id="guard-lines"
          rows={9}
          value={lines ?? defaultGuardLines(hospital ? hospitalName(hospital) : null).join("\n")}
          onChange={(e) => onLines(e.target.value)}
        />
      </Field>
    </FormSection>
  );
}
