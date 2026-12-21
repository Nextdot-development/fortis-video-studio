"use client";

import { useEffect, useRef } from "react";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { UploadList } from "@/components/new-edit/upload-list";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useFileUploads } from "@/hooks/use-file-uploads";
import type { FileRef } from "@/lib/prepare";

export type MythInput = { questions: string; voice: FileRef | null; photo: FileRef | null; voiceBusy: boolean; photoBusy: boolean; subtitles: boolean; introClip: boolean };
export const EMPTY_MYTH: MythInput = { questions: "", voice: null, photo: null, voiceBusy: false, photoBusy: false, subtitles: true, introClip: true };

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
      <div className="flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
        <div>
          <Label htmlFor="new-myth-subtitles">Show the transcript on the video</Label>
          <p className="text-13 text-muted-foreground">What the doctor says, as subtitles. You can change this later in the Questions tab.</p>
        </div>
        <Switch id="new-myth-subtitles" checked={value.subtitles} onCheckedChange={(subtitles) => onChange({ subtitles })} />
      </div>
      <Field label="Question voice (optional)" htmlFor="myth-voice">
        <OneFile
          accept="audio/*,.mp3,.wav,.m4a,.mpeg"
          label="Choose the recording of the myths read aloud"
          hint="One file with every myth in it (e.g. from ElevenLabs): each is found by its words and played on its card"
          onChange={(voice, voiceBusy) => onChange({ voice, voiceBusy })}
        />
      </Field>
      <div className="flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
        <div>
          <Label htmlFor="new-myth-clip">Doctor talking in the intro circle</Label>
          <p className="text-13 text-muted-foreground">A short silent clip from the recording. Turn it off to use a photo.</p>
        </div>
        <Switch
          id="new-myth-clip"
          checked={value.introClip}
          onCheckedChange={(introClip) => onChange({ introClip, ...(introClip ? { photo: null, photoBusy: false } : {}) })}
        />
      </div>
      {!value.introClip && (
        <Field label="Doctor's photo (optional)" htmlFor="myth-photo">
          <OneFile
            accept="image/jpeg,image/png,image/webp"
            label="Choose the doctor's photo for the intro card"
            hint="JPG, PNG or WebP, face in the upper middle · without one, a frame of the recording is used"
            onChange={(photo, photoBusy) => onChange({ photo, photoBusy })}
          />
        </Field>
      )}
    </FormSection>
  );
}
