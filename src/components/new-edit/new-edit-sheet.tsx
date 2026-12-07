"use client";

import { useCallback, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BrollSection } from "@/components/new-edit/broll-section";
import type { SlideInfo } from "@/components/new-edit/broll-row";
import { FormSection } from "@/components/new-edit/form-section";
import { KindPicker } from "@/components/new-edit/kind-picker";
import { EMPTY_MYTH, MythSection, mythLines, type MythInput } from "@/components/new-edit/myth-section";
import { ThumbnailSection } from "@/components/new-edit/thumbnail-section";
import { PlanSection } from "@/components/new-edit/plan-section";
import { RecordingSection } from "@/components/new-edit/recording-section";
import { SpeakerFields, filmHospital } from "@/components/new-edit/speaker-fields";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useDriveImport } from "@/hooks/use-drive-import";
import { useDriveLink } from "@/hooks/use-drive-link";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { usePlanReader } from "@/hooks/use-plan-reader";
import { editKind, type EditKind } from "@/lib/edit-kinds";
import { slideCues } from "@/lib/plan/cues";
import type { Plan, Speaker } from "@/lib/plan/types";
import type { FileRef } from "@/lib/prepare";

const EMPTY_SPEAKER: Speaker = {
  name: null,
  designation: null,
  regNo: null,
  organisation: null,
};

function slidesOf(plan: Plan | null): SlideInfo[] {
  const seen = new Map<number, SlideInfo>();
  const cues = plan ? slideCues(plan) : new Map<number, string>();
  for (const b of plan?.blocks ?? []) {
    for (const s of b.slides) {
      if (!seen.has(s.number))
        seen.set(s.number, {
          number: s.number,
          from: s.from ?? b.from,
          to: s.to ?? b.to,
          label: s.label,
          popup: s.popup,
          context: b.titleCard ?? b.text,
          cue: cues.get(s.number) ?? null,
        });
    }
  }
  return [...seen.values()].sort((a, b) => a.number - b.number);
}

type Props = { onClose: () => void; onCreated: (id: string) => void; initialKind?: EditKind | null };

/** Everything a new edit needs, in a side sheet over the dashboard. */
export function NewEditSheet({ onClose, onCreated, initialKind = null }: Props) {
  // What is being made: the first field.
  const [kind, setKind] = useState<EditKind | null>(initialKind);
  const [title, setTitle] = useState("");
  const [speaker, setSpeaker] = useState<Speaker>(EMPTY_SPEAKER);
  // Named in the hospital line, else found elsewhere in the planning document, else chosen by hand.
  const [chosenHospital, setChosenHospital] = useState("");
  const [mode, setMode] = useState<"upload" | "drive">("upload");
  const [brolls, setBrolls] = useState<Record<number, { ref: FileRef | null; busy: boolean }>>({});
  const [thumbnail, setThumbnail] = useState<{
    ref: FileRef | null;
    busy: boolean;
  }>({ ref: null, busy: false });
  const onThumbnail = useCallback(
    (ref: FileRef | null, busy: boolean) => setThumbnail((t) => (t.ref === ref && t.busy === busy ? t : { ref, busy })),
    [],
  );
  const isMyth = kind === "myth-fact";
  const [submitting, setSubmitting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const uploads = useFileUploads("recording");
  const drive = useDriveLink();
  const imp = useDriveImport();

  const [myth, setMyth] = useState<MythInput>(EMPTY_MYTH);
  const onMyth = useCallback((patch: Partial<MythInput>) => setMyth((m) => ({ ...m, ...patch })), []);

  const onPlan = useCallback((plan: Plan) => {
    setSpeaker((s) => ({
      name: plan.speaker.name ?? s.name,
      designation: plan.speaker.designation ?? s.designation,
      regNo: plan.speaker.regNo ?? s.regNo,
      organisation: plan.speaker.organisation ?? s.organisation,
    }));
    setTitle(
      (t) =>
        t || plan.title || plan.topic || plan.blocks.find((b) => b.titleCard)?.titleCard || plan.blocks.find((b) => b.text)?.text.slice(0, 80) || "",
    );
  }, []);
  const reader = usePlanReader(onPlan);
  const hospital = filmHospital(speaker, chosenHospital || reader.plan?.hospital || "");
  const slides = useMemo(() => slidesOf(reader.plan), [reader.plan]);

  const onBroll = useCallback((number: number, ref: FileRef | null, busy: boolean) => {
    setBrolls((b) => (b[number]?.ref === ref && b[number]?.busy === busy ? b : { ...b, [number]: { ref, busy } }));
  }, []);

  // A Drive download started with Import or Download now is the recording; otherwise the chosen tab decides.
  const importing = !!imp.job || imp.starting;
  const recording: FileRef[] = importing
    ? imp.refs
    : mode === "upload"
      ? uploads.items.flatMap((i) => (i.result ? [{ upload: i.result.upload, name: i.result.name }] : []))
      : drive.ready
        ? [{ driveUrl: drive.url }]
        : [];
  const recordingReady = importing ? imp.ready : mode === "upload" ? uploads.ready : drive.ready;
  const brollBusy = Object.values(brolls).some((b) => b.busy);
  const uploadPct = uploads.items.length
    ? Math.round((uploads.items.reduce((n, i) => n + (i.result ? 1 : i.progress), 0) / uploads.items.length) * 100)
    : 0;
  const missing = !kind
    ? "Choose what you are making."
    : !recordingReady
      ? importing
        ? `Downloading the recording from Google Drive${imp.progress !== null ? ` · ${Math.round(imp.progress * 100)}%` : "…"}`
        : uploads.busy
          ? `Uploading the recording · ${uploadPct}%`
          : "Add the raw recording."
      : !title.trim()
        ? "Add a title."
        : !hospital
          ? "Choose whose logo and end screen to use."
          : isMyth && !mythLines(myth.questions).length
            ? "Add the myths, one per line."
            : isMyth && (myth.voiceBusy || myth.photoBusy)
              ? "Waiting for the Myth vs Fact uploads…"
              : brollBusy
            ? "Waiting for b-roll uploads…"
            : thumbnail.busy
              ? "Waiting for the thumbnail upload…"
              : null;
  // Closing would throw away uploads or a read document: ask first.
  const started =
    uploads.items.length > 0 ||
    importing ||
    !!reader.plan ||
    drive.ready ||
    Object.values(brolls).some((b) => b.ref || b.busy) ||
    !!thumbnail.ref ||
    thumbnail.busy ||
    !!myth.questions.trim() ||
    !!myth.voice ||
    !!myth.photo;
  const close = () => (started && !submitting ? setConfirmClose(true) : onClose());

  async function submit() {
    setSubmitting(true);
    try {
      const res = await fetch("/api/edits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          hospital,
          speaker,
          plan: reader.plan,
          planSource: reader.source,
          recording,
          brolls: Object.entries(brolls).flatMap(([slide, b]) => (b.ref ? [{ slide: Number(slide), file: b.ref }] : [])),
          thumbnail: thumbnail.ref,
          kind,
          myth: isMyth ? { questions: mythLines(myth.questions), voice: myth.voice, photo: myth.photo } : null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      toast.success(`Created ${title}. The recording is being prepared.`);
      onCreated(body.id);
    } catch (err) {
      toast.error((err as Error).message);
      setSubmitting(false);
    }
  }

  const rawLink = reader.plan?.links.find((l) => l.kind === "raw")?.url ?? null;
  const brollLinks = useMemo(() => reader.plan?.links.filter((l) => l.kind === "broll") ?? [], [reader.plan]);

  return (
    <Sheet
      onClose={close}
      label="New edit"
      header={
        <>
          <h2 className="text-lg font-semibold tracking-[-0.01em]">New edit{kind ? ` · ${editKind(kind)?.label}` : ""}</h2>
        </>
      }
      footer={
        <>
          <p className="mr-auto min-w-0 text-13 text-muted-foreground" role="status">
            {missing ?? "Everything needed is in."}
          </p>
          <Button variant="outline" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!!missing || submitting}>
            {submitting && <Loader2 className="animate-spin" />} Create edit
          </Button>
        </>
      }
    >
      <KindPicker value={kind} onPick={setKind} />
      <RecordingSection mode={mode} onMode={setMode} uploads={uploads} drive={drive} suggestedLink={rawLink} imp={imp} />
      <PlanSection reader={reader} />
      <FormSection label="3. Name plate and title">
        <Field label="Title" htmlFor="title">
          <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What Is White Coat Hypertension?" />
        </Field>
        <SpeakerFields speaker={speaker} chosen={chosenHospital || reader.plan?.hospital || ""} onSpeaker={setSpeaker} onChoose={setChosenHospital} />
      </FormSection>
      {isMyth && <MythSection number={4} value={myth} onChange={onMyth} />}
      {reader.plan && <BrollSection number={isMyth ? 5 : 4} slides={slides} links={brollLinks} onChange={onBroll} />}
      <ThumbnailSection number={4 + (isMyth ? 1 : 0) + (reader.plan ? 1 : 0)} onChange={onThumbnail} poster={kind === "bg-cut"} />
      <ConfirmDialog
        open={confirmClose}
        title="Discard this new edit?"
        description="The files you uploaded here and the planning document you added are dropped, and nothing is created."
        confirmLabel="Discard"
        onClose={() => setConfirmClose(false)}
        onConfirm={async () => {
          await imp.cancel();
          onClose();
        }}
      />
    </Sheet>
  );
}
