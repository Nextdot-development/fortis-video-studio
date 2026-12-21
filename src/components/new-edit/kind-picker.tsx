"use client";

import { FormSection } from "@/components/new-edit/form-section";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EDIT_KINDS, editKind, isTestimonial, TESTIMONIAL_KINDS, type EditKind } from "@/lib/edit-kinds";

/** New edit, first field: what is being made, chosen from a dropdown. */
export function KindPicker({ value, onPick }: { value: EditKind | null; onPick: (kind: EditKind) => void }) {
  const chosen = editKind(value);
  return (
    <FormSection label="Type">
      <Select value={value ?? ""} onValueChange={(v) => onPick(v as EditKind)}>
        <SelectTrigger id="edit-kind" aria-label="Type" className="@c2:max-w-[384px]">
          <SelectValue placeholder="Choose what you are making">{chosen?.label ?? null}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {EDIT_KINDS.filter((k) => !isTestimonial(k.id)).map((k) => (
            <SelectItem key={k.id} value={k.id}>
              {k.label}
            </SelectItem>
          ))}
          {/* The four patient testimonial types together under one heading. */}
          <SelectGroup>
            <SelectLabel>Patient testimonial</SelectLabel>
            {TESTIMONIAL_KINDS.map((k) => (
              <SelectItem key={k.id} value={k.id} className="pl-5">
                {k.short}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {chosen && !chosen.template && (
        <p className="text-13 text-muted-foreground">
          {chosen.label} has no look of its own yet: it is made in the standard{" "}
          {chosen.format === "short" ? "Shorts" : chosen.format === "long" ? "long-video" : "Shorts or long-video (from the recording's shape)"} look
          for now.
        </p>
      )}
    </FormSection>
  );
}
