"use client";

import { useCallback, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BrollSection } from "@/components/new-edit/broll-section";
import type { SlideInfo } from "@/components/new-edit/broll-row";
import { FormSection } from "@/components/new-edit/form-section";
import { KindPicker } from "@/components/new-edit/kind-picker";
import { EMPTY_MYTH, MythSection, mythLines, type MythInput } from "@/components/new-edit/myth-section";
import { AskSection } from "@/components/new-edit/ask-section";
import { ThumbnailSection } from "@/components/new-edit/thumbnail-section";
import { PlanSection } from "@/components/new-edit/plan-section";
import { RecordingSection, type RecordingMode } from "@/components/new-edit/recording-section";
import { SpeakerFields, filmHospital } from "@/components/new-edit/speaker-fields";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useDriveImport } from "@/hooks/use-drive-import";
import { useDriveLinks } from "@/hooks/use-drive-links";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { usePlanReader } from "@/hooks/use-plan-reader";
import { GuardSection, guardLines } from "@/components/new-edit/guard-section";
import { editKind, isGuard, isPatientSpeaks, type EditKind } from "@/lib/edit-kinds";
import { withTitles } from "@/lib/plan/centre";
import { findHospital } from "@/lib/brand/hospitals";
import { slideCues } from "@/lib/plan/cues";
import { planClips } from "@/lib/plan/clips";
import type { Plan, Speaker } from "@/lib/plan/types";
import { mythsFromPlan } from "@/lib/render/myth";
import { formatTime } from "@/lib/plan/time";
import { TimeInput } from "@/components/edit-panel/range-card";
import type { FileRef } from "@/lib/prepare";
import { useHospitals } from "@/hooks/use-hospitals";

const EMPTY_SPEAKER: Speaker = {
  name: null,
  designation: null,
  regNo: null,
  organisation: null,
};

/** Edit types that work without a planning document. */
const OPTIONAL_PLAN = { "bg-cut": true, testimonial: true, "testimonial-doctor": true, "testimonial-long": true, "testimonial-doctor-long": true } as const;

function slidesOf(read: Plan | null): SlideInfo[] {
  const plan = read ? withTitles(read) : null;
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
          titleCard: !!b.titleCard,
        });
    }
  }
  return [...seen.values()].sort((a, b) => a.number - b.number);
}

type Props = { onClose: () => void; onCreated: (id: string) => void; initialKind?: EditKind | null };

/** Everything a new edit needs, in a side sheet over the dashboard. */
export function NewEditSheet({ onClose, onCreated, initialKind = null }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  // What is being made: the first field.
  const [kind, setKind] = useState<EditKind | null>(initialKind);
  const [title, setTitle] = useState("");
  const [speaker, setSpeaker] = useState<Speaker>(EMPTY_SPEAKER);
  // Named in the hospital line, else found elsewhere in the planning document, else chosen by hand.
  const [chosenHospital, setChosenHospital] = useState("");
  const [range, setRange] = useState<{ start: number | null; end: number | null }>({ start: null, end: null });
  const [mode, setMode] = useState<RecordingMode>("upload");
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
  // Ask the Expert: the question read aloud (optional here; it can be added later in the Sound tab).
  const isAsk = kind === "ask-expert";
  const [askVoice, setAskVoice] = useState<{ ref: FileRef | null; busy: boolean }>({ ref: null, busy: false });
  const onAskVoice = useCallback((ref: FileRef | null, busy: boolean) => setAskVoice((v) => (v.ref === ref && v.busy === busy ? v : { ref, busy })), []);
  // Guard of Honour: no speaker, planning document or b-roll; its lines are null until they are changed.
  const guard = isGuard(kind);
  const [tribute, setTribute] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const uploads = useFileUploads("recording");
  const drive = useDriveLinks();
  const imp = useDriveImport();

  const [typedMyth, setMyth] = useState<MythInput>(EMPTY_MYTH);
  // Until the myths are typed, they are the planning sheet's questions (its opening line left out).
  const [mythTyped, setMythTyped] = useState(false);
  const onMyth = useCallback((patch: Partial<MythInput>) => {
    if ("questions" in patch) setMythTyped(true);
    setMyth((m) => ({ ...m, ...patch }));
  }, []);

  const onPlan = useCallback((plan: Plan) => {
    // Guard of Honour: the document is the tribute's text; it names no doctor or title.
    if (guard) return;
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
  }, [guard]);
  const reader = usePlanReader(onPlan);
  // The document's lines until they are changed by hand.
  const plannedTribute = guard && reader.plan?.tribute?.length ? reader.plan.tribute.join("\n") : null;
  const tributeText = tribute ?? plannedTribute;
  const plannedMyths = useMemo(() => mythsFromPlan(reader.plan).map((q) => q.text).join("\n"), [reader.plan]);
  const myth = mythTyped || !plannedMyths ? typedMyth : { ...typedMyth, questions: plannedMyths };
  const askQuestion = useMemo(() => {
    const blocks = reader.plan?.blocks ?? [];
    return (blocks.find((b) => b.voiceover) ?? blocks[0])?.text || null;
  }, [reader.plan]);
  const hospital = guard ? chosenHospital || reader.plan?.hospital || "" : filmHospital(speaker, chosenHospital || reader.plan?.hospital || "");
  const slides = useMemo(() => slidesOf(reader.plan), [reader.plan]);
  // Title card pictures (long videos, not the doctor-tells testimonial whose title card is text only) are not b-roll.
  const titlePictures = editKind(kind)?.format === "long" && kind !== "testimonial-doctor-long";
  const titleRows = useMemo(() => (titlePictures ? slides.filter((s) => s.titleCard) : []), [slides, titlePictures]);
  const brollRows = useMemo(() => (titlePictures ? slides.filter((s) => !s.titleCard) : slides), [slides, titlePictures]);

  const onBroll = useCallback((number: number, ref: FileRef | null, busy: boolean) => {
    setBrolls((b) => (b[number]?.ref === ref && b[number]?.busy === busy ? b : { ...b, [number]: { ref, busy } }));
  }, []);

  // A Drive download started with Import or Download now is the recording; otherwise the chosen tab decides.
  const importing = !!imp.job || imp.starting;
  const recording: FileRef[] = importing
    ? imp.refs
    : mode !== "drive"
      ? uploads.items.flatMap((i) => (i.result ? [{ upload: i.result.upload, name: i.result.name }] : []))
      : drive.ready
        ? drive.urls.map((driveUrl) => ({ driveUrl }))
        : [];
  const recordingReady = importing ? imp.ready : mode !== "drive" ? uploads.ready : drive.ready;
  const brollBusy = Object.values(brolls).some((b) => b.busy);
  const uploadPct = uploads.items.length
    ? Math.round((uploads.items.reduce((n, i) => n + (i.result ? 1 : i.progress), 0) / uploads.items.length) * 100)
    : 0;
  // Without Start and End lines a Short runs from the planning document's first line to its last (timeline.ts
  // withBounds); BG cut and long videos from the first word to the last. Shown as the boxes' placeholders.
  const rowBlocks = kind !== "bg-cut" && kind !== "long" && kind !== "myth-fact" && reader.plan?.mode === "table" && !planClips(reader.plan).length ? reader.plan.blocks : [];
  const rowBounds = rowBlocks.length
    ? { start: formatTime(Math.min(...rowBlocks.map((b) => b.from))), end: formatTime(Math.max(...rowBlocks.map((b) => b.to ?? b.from))) }
    : null;
  const missing = !kind
    ? "Choose what you are making."
    : !recordingReady
      ? importing
        ? `Downloading the recording from Google Drive${imp.progress !== null ? ` · ${Math.round(imp.progress * 100)}%` : "…"}`
        : uploads.busy
          ? `Uploading the recording · ${uploadPct}%`
          : guard
            ? "Add the clips of the ceremony."
            : "Add the raw recording."
      : !hospital && !isPatientSpeaks(kind)
          ? "Choose whose logo and end screen to use."
          : isMyth && !mythLines(myth.questions).length
            ? "Add the myths, one per line."
            : isMyth && (myth.voiceBusy || myth.photoBusy)
              ? "Waiting for the Myth vs Fact uploads…"
              : isAsk && askVoice.busy
                ? "Waiting for the question voice upload…"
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
    !!reader.pending ||
    drive.any ||
    Object.values(brolls).some((b) => b.ref || b.busy) ||
    !!thumbnail.ref ||
    thumbnail.busy ||
    tribute !== null ||
    !!myth.questions.trim() ||
    !!myth.voice ||
    !!myth.photo ||
    !!askVoice.ref ||
    askVoice.busy;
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
          speaker: guard ? EMPTY_SPEAKER : speaker,
          plan: guard ? null : reader.plan,
          planSource: guard ? null : reader.source,
          planPending: guard || reader.plan ? null : reader.pending,
          recording,
          brolls: guard ? [] : Object.entries(brolls).flatMap(([slide, b]) => (b.ref ? [{ slide: Number(slide), file: b.ref }] : [])),
          thumbnail: thumbnail.ref,
          range: guard ? null : range,
          kind,
          guard: guard && tributeText !== null ? { lines: guardLines(tributeText) } : null,
          question: isAsk && askVoice.ref ? { voice: askVoice.ref } : null,
          myth: isMyth ? { questions: mythLines(myth.questions), voice: myth.voice, photo: myth.photo, subtitles: myth.subtitles, introClip: myth.introClip } : null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      toast.success(`Created ${title.trim() || "the edit"}. The recording is being prepared.`);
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
          <h2 className="truncate text-15 leading-7 font-semibold">New edit{kind ? ` · ${editKind(kind)?.label}` : ""}</h2>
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
      {guard && (
        <>
          <PlanSection
            reader={reader}
            optional
            summary={
              <p className="text-13 text-muted-foreground" role="status">
                {plannedTribute ? `${reader.plan!.tribute!.length} lines read, shown below. Long sentences are split so each fits the screen.` : "No tribute text was found in this document, so the standard lines are used."}
              </p>
            }
          />
          <GuardSection hospital={hospital} onHospital={setChosenHospital} lines={tributeText} onLines={setTribute} />
          <FormSection label="Title" optional>
            <Input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Guard of Honour · Fortis Hospital, Mulund" />
          </FormSection>
        </>
      )}
      {guard ? null : kind && kind in OPTIONAL_PLAN ? (
        <PlanSection reader={reader} optional />
      ) : (
        <PlanSection reader={reader} />
      )}
      {/* Where the video starts and ends in the recording: optional; the planning document's when it gives them. */}
      {!guard && (<>
      <FormSection
        label="Start and end"
        optional
      >
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-13">
            Start
            <TimeInput value={range.start} placeholder={reader.plan?.start ? formatTime(reader.plan.start.time) : (rowBounds?.start ?? "0:00")} label="Start of the video in the recording" onCommit={(v) => setRange((r) => ({ ...r, start: v }))} />
          </label>
          <label className="flex items-center gap-2 text-13">
            End
            <TimeInput value={range.end} placeholder={reader.plan?.end ? formatTime(reader.plan.end.time) : (rowBounds?.end ?? "1:30")} label="End of the video in the recording" onCommit={(v) => setRange((r) => ({ ...r, end: v }))} />
          </label>
        </div>
      </FormSection>
      <FormSection label={isPatientSpeaks(kind) ? "3. Patient and title" : "3. Name plate and title"}>
        <Field label="Title" htmlFor="title" optional>
          <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What Is White Coat Hypertension?" />
        </Field>
        <SpeakerFields
          speaker={speaker}
          chosen={chosenHospital || reader.plan?.hospital || ""}
          onSpeaker={setSpeaker}
          onChoose={setChosenHospital}
          patient={isPatientSpeaks(kind)}
          // No planning document, or one that names no hospital: chosen from the list.
          pickHospital={!reader.plan || (!reader.plan.hospital && !findHospital(reader.plan.speaker.organisation))}
        />
      </FormSection>
      </>)}
      {isMyth && <MythSection number={4} value={myth} onChange={onMyth} />}
      {isAsk && <AskSection number={4} question={askQuestion} onChange={onAskVoice} />}
      {/* Long videos: the title cards' pictures in their own section, apart from the b-roll. */}
      {!guard && reader.plan && titleRows.length > 0 && <BrollSection number={isMyth || isAsk ? 5 : 4} titles slides={titleRows} links={brollLinks} onChange={onBroll} />}
      {!guard && reader.plan && <BrollSection number={(isMyth || isAsk ? 5 : 4) + (titleRows.length ? 1 : 0)} slides={brollRows} links={brollLinks} onChange={onBroll} />}
      <ThumbnailSection number={guard ? 4 : 4 + (isMyth || isAsk ? 1 : 0) + (reader.plan ? 1 : 0) + (reader.plan && titleRows.length ? 1 : 0)} onChange={onThumbnail} poster={kind === "bg-cut"} />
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
