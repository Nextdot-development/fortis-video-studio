"use client";

import { useEffect, useRef } from "react";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { UploadList } from "@/components/new-edit/upload-list";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useFileUploads } from "@/hooks/use-file-uploads";
import type { FileRef } from "@/lib/prepare";

export type MythInput = { questions: string; voice: FileRef | null; photo: FileRef | null; voiceBusy: boolean; photoBusy: boolean };
export const EMPTY_MYTH: MythInput = { questions: "", voice: null, photo: null, voiceBusy: false, photoBusy: false };

/** The myths, one per line, as they should read on the cards. */
export const mythLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-•*])\s*/, "").trim())
    .filter(Boolean);

type Props = { number: number; value: MythInput; onChange: (patch: Partial<MythInput>) => void };

/** One optional file (the questions read aloud, or the doctor's photo). */
function OneFile({ accept, label, hint, onChange }: { accept: string; label: string; hint: string; onChange: (ref: FileRef | null, busy: boolean) => void }) {
  const uploads = useFileUploads("file");
  const item = uploads.items[0];
  // Reported only when the upload changes (the callback itself may be new on every render).
  const report = useRef(onChange);
  useEffect(() => {
    report.current = onChange;
  });
  useEffect(() => {
    report.current(item?.result ? { upload: item.result.upload, name: item.result.name } : null, uploads.busy);
  }, [item?.result, uploads.busy]);
  return item ? (
    <UploadList items={uploads.items} onRemove={uploads.remove} />
  ) : (
    <FileDrop compact accept={accept} label={label} hint={hint} onFiles={(f) => uploads.add(f.slice(0, 1), true)} />
  );
}

/** Myth vs Fact: the myths for the question cards, the voice that reads them, and the doctor's photo for the intro. */
export function MythSection({ number, value, onChange }: Props) {
  const count = mythLines(value.questions).length;
  return (
    <FormSection
      label={`${number}. Myths`}
      description="One per line, as it should read on its card. The doctor's answer to each is found in the recording; you can adjust it after."
    >
      <Field label={count ? `Myths (${count})` : "Myths"} htmlFor="myths">
        <Textarea
          id="myths"
          rows={6}
          value={value.questions}
          onChange={(e) => onChange({ questions: e.target.value })}
          placeholder={"Is infertility caused only by hormonal imbalances?\nPainful periods normal after the age of 30?"}
        />
      </Field>
      <Field label="Question voice (optional)" htmlFor="myth-voice">
        <OneFile
          accept="audio/*,.mp3,.wav,.m4a,.mpeg"
          label="Choose the recording of the myths read aloud"
          hint="One file, the myths in the same order, with a pause between each (e.g. from ElevenLabs)"
          onChange={(voice, voiceBusy) => onChange({ voice, voiceBusy })}
        />
      </Field>
      <Field label="Doctor's photo (optional)" htmlFor="myth-photo">
        <OneFile
          accept="image/jpeg,image/png,image/webp"
          label="Choose the doctor's photo for the intro card"
          hint="JPG, PNG or WebP, face in the upper middle · without one, a frame of the recording is used"
          onChange={(photo, photoBusy) => onChange({ photo, photoBusy })}
        />
      </Field>
    </FormSection>
  );
}
