"use client";

import { FormSection } from "@/components/new-edit/form-section";
import { OneFile } from "@/components/new-edit/myth-section";
import { Field } from "@/components/ui/field";
import type { FileRef } from "@/lib/prepare";

type Props = {
  number: number;
  /** The question read from the planning document (its "Voiceover to be used" row, else its first). */
  question: string | null;
  onChange: (ref: FileRef | null, busy: boolean) => void;
};

/** Ask the Expert: the recording of the question read aloud, played while the doctor listens. */
export function AskSection({ number, question, onChange }: Props) {
  return (
    <FormSection label={`${number}. Question`}>
      {question && <p className="rounded-sm border px-3.5 py-3 text-13">{question}</p>}
      <Field label="Question voice" htmlFor="ask-voice" optional>
        <OneFile accept="audio/*,.mp3,.wav,.m4a,.mpeg" label="Choose the recording of the question read aloud" hint="MP3, WAV or M4A" onChange={onChange} />
      </Field>
    </FormSection>
  );
}
