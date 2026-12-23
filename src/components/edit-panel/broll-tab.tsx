"use client";

import { useShowInPreview } from "@/components/edit/edit-preview";
import { titleSlides, withTitles } from "@/lib/plan/centre";
import { isDoctorTells } from "@/lib/edit-kinds";

import { useCallback, useMemo, useRef, useState } from "react";
import { ImageOff, Loader2, Plus, Presentation } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { uploadFile } from "@/lib/client/upload";
import { toast } from "sonner";
import { BrollNew } from "@/components/edit-panel/broll-new";
import { BrollSlideCard } from "@/components/edit-panel/broll-slide-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { clock } from "@/lib/client/time";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { FullEdit } from "@/hooks/use-edit";
import type { FileRef } from "@/lib/prepare";
import type { BrollFrame } from "@/lib/render/settings";
import { toRaw, type Timeline } from "@/lib/render/timeline";
import type { PlateAt } from "@/components/edit-panel/plate-timing";
import { captionWordsOf } from "@/lib/transcript-edit";

type Props = {
  edit: FullEdit;
  send: (url: string, method: string, body?: unknown) => Promise<true | string>;
};

export function BrollTab({ edit, send }: Props) {
  const showInPreview = useShowInPreview();
  const timeline = edit.timeline as Timeline | null;
  // A BG cut made without a planning document: b-roll is added here by hand, each with its own times.
  // BG cut and patient testimonials may be made without a planning document (or with one that names no slides):
  // b-roll is then added here by hand, each with its own times. A b-roll that is not one of the plan's slides is one.
  const planSlides = useMemo(
    () =>
      new Set(
        (edit.plan?.blocks ?? []).flatMap((b) => b.slides.map((x) => x.number)),
      ),
    [edit.plan],
  );
  const manual =
    [
      "bg-cut",
      "myth-fact",
      "testimonial",
      "testimonial-doctor",
      "testimonial-long",
      "testimonial-doctor-long",
    ].includes(edit.kind ?? "") && planSlides.size === 0;
  const [adding, setAdding] = useState(false);
  // Long videos (not the doctor-tells testimonial, whose title card is text only): title cards have a picture frame.
  const titlePictures =
    edit.format === "long" && edit.kind !== "testimonial-doctor-long";
  const titleSlideSet = useMemo(() => titleSlides(edit.plan), [edit.plan]);
  const words = useMemo(
    () => captionWordsOf(edit.settings, edit.recording?.transcript),
    [edit.settings, edit.recording?.transcript],
  );

  const slides = useMemo(() => {
    const seen = new Map<
      number,
      {
        number: number;
        label: string | null;
        popup: boolean;
        context: string;
        planned: PlateAt | null;
      }
    >();
    for (const b of edit.plan ? withTitles(edit.plan).blocks : []) {
      // A long video's title card pictures are not b-roll: they are set in the On-screen text tab.
      if (b.titleCard && titlePictures) continue;
      // Where the plan puts each slide (recording seconds): its own times, else its share of the row's time.
      const untimed = b.slides.filter((s) => s.from === null);
      const end = b.to ?? b.from + 3;
      for (const s of b.slides) {
        if (seen.has(s.number)) continue;
        const k = untimed.indexOf(s);
        const part = (end - b.from) / Math.max(1, untimed.length);
        const planned =
          s.from !== null && s.to !== null
            ? { from: s.from, to: s.to }
            : {
                from: round1(b.from + k * part),
                to: round1(b.from + (k + 1) * part),
              };
        seen.set(s.number, {
          number: s.number,
          label: s.label,
          popup: s.popup,
          context: b.titleCard ?? b.text,
          planned,
        });
      }
    }
    for (const b of edit.brolls) {
      if (seen.has(b.slide) || (titlePictures && titleSlideSet.has(b.slide)))
        continue;
      const at =
        (b.settings as { at?: PlateAt | null } | undefined)?.at ?? null;
      const said =
        at && words
          ? words
              .filter((w) => w.start < at.to && w.end > at.from)
              .map((w) => w.text)
              .join(" ")
          : "";
      seen.set(b.slide, {
        number: b.slide,
        label: null,
        popup: false,
        context: said,
        planned: at,
      });
    }
    return [...seen.values()].sort((a, b) => a.number - b.number);
  }, [edit.plan, edit.brolls, words, titlePictures, titleSlideSet]);
  // Planned slides still without a video (forgotten when the edit was made).
  const missing = slides.filter(
    (x) => !edit.brolls.some((b) => b.slide === x.number && b.path),
  );

  // A frame of the doctor as the backdrop, so an inset clip is seen in place.
  const t = timeline?.segments[0]
    ? (timeline.segments[0].from + timeline.segments[0].to) / 2
    : 1;
  const background = `/api/edits/${edit.id}/frame?t=${t.toFixed(2)}`;

  const saveFrame = useCallback(
    (
      slide: number,
      frame: BrollFrame & { at: PlateAt | null; hideFaces?: boolean },
    ) =>
      send(`/api/edits/${edit.id}/brolls/${slide}`, "PATCH", {
        settings: frame,
      }),
    [edit.id, send],
  );
  const replace = useCallback(
    async (slide: number, file: FileRef) => {
      // Times set by hand stay with the slide when its video is replaced.
      const before = edit.brolls.find((b) => b.slide === slide)?.settings as
        { at?: PlateAt | null; hideFaces?: boolean } | undefined;
      const result = await send(`/api/edits/${edit.id}/brolls`, "POST", {
        slide,
        file,
        at: before?.at ?? null,
        hideFaces: before?.hideFaces,
      });
      if (result === true)
        toast.success(
          manual
            ? `Added b-roll ${slide}.`
            : `Added the b-roll for slide ${slide}.`,
        );
      else toast.error(result);
      return result === true;
    },
    [edit.id, edit.brolls, manual, send],
  );
  // A new b-roll takes the next number after every slide, planned or added.
  const next =
    Math.max(0, ...planSlides, ...edit.brolls.map((b) => b.slide)) + 1;
  const addNew = useCallback(
    async (at: PlateAt, file: FileRef) => {
      const result = await send(`/api/edits/${edit.id}/brolls`, "POST", {
        slide: next,
        file,
        at,
      });
      if (result === true) {
        toast.success(`Added b-roll ${next}.`);
        setAdding(false);
      } else toast.error(result);
      return result === true;
    },
    [edit.id, next, send],
  );
  // A new b-roll starts after the last one (else a second into the film), three seconds long.
  const lastEnd = Math.max(
    0,
    ...edit.brolls.map(
      (b) => (b.settings as { at?: PlateAt | null } | undefined)?.at?.to ?? 0,
    ),
  );
  const firstFrom = timeline?.segments[0]?.from ?? 0;
  const initial = {
    from: round1(Math.max(lastEnd + 0.5, firstFrom + 1)),
    to: round1(Math.max(lastEnd + 0.5, firstFrom + 1) + 3),
  };
  // A b-roll not wanted: its video goes, and a planned slide is also taken off its panel, so it is not asked for again.
  const remove = useCallback(
    async (slide: number) => {
      // A title card's slide ("Centre OST: Slide 1") comes from the panel's text, not its slide list.
      if (!planSlides.has(slide) && !edit.brolls.some((b) => b.slide === slide))
        return void toast.error(
          `Slide ${slide} is named in a panel's text. Change that panel in On-screen text.`,
        );
      if (edit.brolls.some((b) => b.slide === slide)) {
        const result = await send(
          `/api/edits/${edit.id}/brolls/${slide}`,
          "DELETE",
        );
        if (result !== true) return void toast.error(result);
      }
      if (edit.plan && planSlides.has(slide)) {
        const plan = {
          ...edit.plan,
          blocks: edit.plan.blocks.map((b) => ({
            ...b,
            slides: b.slides.filter((x) => x.number !== slide),
          })),
        };
        const result = await send(`/api/edits/${edit.id}`, "PATCH", { plan });
        if (result !== true) return void toast.error(result);
      }
      toast.success(
        `Removed ${planSlides.has(slide) ? "slide" : "b-roll"} ${slide}.`,
      );
    },
    [edit.id, edit.brolls, edit.plan, planSlides, send],
  );

  // A Canva download (a zip, one file per page): page 1 to the first slide, and so on.
  const canvaInput = useRef<HTMLInputElement>(null);
  const [canvaBusy, setCanvaBusy] = useState<string | null>(null);
  const [askCanva, setAskCanva] = useState(false);
  const withCanva = !manual && planSlides.size > 0 && !!edit.format;
  const addCanva = async (zip: File) => {
    setCanvaBusy("Uploading the Canva download…");
    try {
      const up = await uploadFile(
        zip,
        (f) =>
          setCanvaBusy(
            `Uploading the Canva download · ${Math.round(f * 100)}%`,
          ),
        undefined,
        "canva",
      );
      setCanvaBusy("Putting the pages on the slides…");
      const r = await fetch(`/api/edits/${edit.id}/brolls/canva`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ file: { upload: up.upload, name: up.name } }),
      });
      const body = (await r.json().catch(() => ({}))) as {
        error?: string;
        placed?: number;
        pictures?: number;
        extraPages?: number;
        slidesWithout?: number[];
      };
      if (!r.ok)
        throw new Error(body.error ?? "The Canva download could not be used.");
      // The edit as it is now, with its new b-roll.
      await send(`/api/edits/${edit.id}`, "GET");
      const n = body.placed ?? 0;
      toast.success(
        `${n} Canva page${n === 1 ? "" : "s"} put on the slides in order${body.pictures ? ` (${body.pictures} as picture${body.pictures === 1 ? "" : "s"}: nothing moves in ${body.pictures === 1 ? "it" : "them"})` : ""}.` +
          (body.extraPages
            ? ` ${body.extraPages} page${body.extraPages === 1 ? " was" : "s were"} left over.`
            : "") +
          (body.slidesWithout?.length
            ? ` No page for slide ${body.slidesWithout.join(", ")}.`
            : ""),
        { duration: 10_000 },
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCanvaBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>B-roll</CardTitle>
        {/* More b-roll can be added to any edit, planned or not, with its own times. */}
        <CardAction className="flex flex-wrap items-center gap-2">
          {slides.length > 0 && (
            <Badge tone={missing.length ? "warn" : "ok"}>
              {slides.length - missing.length} of {slides.length} added
            </Badge>
          )}
          {edit.format && !adding && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add b-roll
            </Button>
          )}
          {withCanva && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!!canvaBusy}
                onClick={() =>
                  edit.brolls.length
                    ? setAskCanva(true)
                    : canvaInput.current?.click()
                }
              >
                {canvaBusy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Presentation />
                )}{" "}
                {canvaBusy ?? "Add a Canva download"}
              </Button>
              <input
                ref={canvaInput}
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void addCanva(f);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </CardAction>
      </CardHeader>
      <ConfirmDialog
        open={askCanva}
        title="Replace the b-roll with the Canva pages?"
        description="Page 1 goes on the first slide, page 2 on the second, and so on, replacing the clips those slides have now. Download the design from Canva as MP4 video with “Download pages as separate files” ticked."
        confirmLabel="Choose the zip"
        onConfirm={() => {
          setAskCanva(false);
          canvaInput.current?.click();
        }}
        onClose={() => setAskCanva(false)}
      />
      <CardContent className="flex flex-col gap-4">
        {!edit.format ? (
          <p className="text-sm text-muted-foreground">
            B-roll can be framed once the recording is prepared.
          </p>
        ) : (
          <>
            {missing.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-sm border border-warn/40 bg-warn/5 px-3 py-2 text-13">
                <span>No video yet:</span>
                {missing.map((m) => (
                  <Button
                    key={m.number}
                    size="sm"
                    variant="outline"
                    className="h-7 px-2"
                    onClick={() =>
                      document
                        .getElementById(`broll-slide-${m.number}`)
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        })
                    }
                  >
                    {planSlides.has(m.number) ? "Slide" : "B-roll"} {m.number}
                    {m.planned ? ` · ${clock(m.planned.from, false)}` : ""}
                  </Button>
                ))}
              </div>
            )}
            {adding && (
              <BrollNew
                number={next}
                words={words}
                initial={initial}
                onAdd={addNew}
                onCancel={() => setAdding(false)}
              />
            )}
            {!slides.length && !adding && (
              <EmptyState
                icon={ImageOff}
                title={manual ? "No b-roll yet" : "No b-roll slides"}
                description={
                  manual
                    ? "No planning document slides for this video. Add b-roll and choose when it plays: pick a line of the transcript or type the times."
                    : "The planning document has no slides. Add a slide number to a panel in On-screen text to give it b-roll."
                }
              />
            )}
            {slides.map((s) => {
              const broll =
                edit.brolls.find((b) => b.slide === s.number) ?? null;
              const w = timeline?.brolls.find((b) => b.slide === s.number);
              const shownAt =
                w && timeline
                  ? {
                      from:
                        Math.round(toRaw(timeline.segments, w.start) * 10) / 10,
                      to: Math.round(toRaw(timeline.segments, w.end) * 10) / 10,
                    }
                  : null;
              return (
                // Working on a slide shows it in the preview.
                <div
                  id={`broll-slide-${s.number}`}
                  key={`${s.number}-${broll?.id ?? "none"}`}
                  onFocusCapture={() =>
                    showInPreview({ raw: (shownAt ?? s.planned)?.from ?? 0 })
                  }
                  onPointerDownCapture={() =>
                    showInPreview({ raw: (shownAt ?? s.planned)?.from ?? 0 })
                  }
                >
                  <BrollSlideCard
                    slide={s}
                    broll={broll}
                    format={edit.format!}
                    bgcut={
                      edit.kind === "bg-cut"
                        ? {
                            cutout: `/api/edits/${edit.id}/cutout?t=${doctorAt(shownAt, s.planned, t).toFixed(2)}`,
                          }
                        : null
                    }
                    background={
                      edit.kind === "bg-cut"
                        ? `/api/edits/${edit.id}/frame?t=${doctorAt(shownAt, s.planned, t).toFixed(2)}`
                        : background
                    }
                    rendered={edit.status === "done"}
                    shownAt={shownAt}
                    cue={w?.cue ?? null}
                    planned={
                      s.planned ??
                      (timeline?.segments[0]
                        ? {
                            from: Math.round(timeline.segments[0].from + 1),
                            to: Math.round(timeline.segments[0].from + 4),
                          }
                        : null)
                    }
                    manual={!planSlides.has(s.number)}
                    faceBlur={isDoctorTells(edit.kind)}
                    note={noteFor(s.number, timeline?.warnings ?? [])}
                    onSaveFrame={saveFrame}
                    onReplace={replace}
                    onRemove={remove}
                  />
                </div>
              );
            })}
          </>
        )}
      </CardContent>
    </Card>
  );
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The moment of the recording a b-roll's preview shows the doctor at: the middle of when it plays (else of when it is planned). */
const doctorAt = (
  shownAt: PlateAt | null,
  planned: PlateAt | null,
  fallback: number,
) => {
  const at = shownAt ?? planned;
  return at ? (at.from + at.to) / 2 : fallback;
};

/**
 * What the timeline says about one slide's video, in plain words: why it is not in the film (`left`), or why it was
 * shortened.
 */
function noteFor(
  slide: number,
  warnings: string[],
): { text: string; left: boolean } | null {
  const w = warnings.find((x) =>
    new RegExp(String.raw`\bslides? ${slide}\b|\bslide ${slide}'s`, "i").test(
      x,
    ),
  );
  if (!w) return null;
  if (/name plate/i.test(w) && /left out/i.test(w))
    return {
      text: "The doctor's name card is on screen at that time. Choose a time before or after it.",
      left: true,
    };
  if (/name plate/i.test(w))
    return {
      text: "Made a little shorter so the doctor's name card is not covered.",
      left: false,
    };
  if (/cut part/i.test(w))
    return {
      text: "That part of the recording is cut out of the film. Choose a time in the part that is kept.",
      left: true,
    };
  if (/same clip/i.test(w))
    return {
      text: "This is the same video as an earlier slide, and each video is shown only once.",
      left: true,
    };
  if (/only [\d.]+ s/i.test(w))
    return {
      text: "The video is shorter than the time you set, so it ends when the video ends.",
      left: false,
    };
  return null;
}
