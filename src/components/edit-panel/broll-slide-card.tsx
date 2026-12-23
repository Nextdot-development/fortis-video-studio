"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Clock,
  Move,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { AutosaveBar } from "@/components/autosave-bar";
import { BrollAdd } from "@/components/edit-panel/broll-add";
import { BrollPreview } from "@/components/edit-panel/broll-preview";
import type { PlateAt } from "@/components/edit-panel/plate-timing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useAutosave } from "@/hooks/use-autosave";
import { Input } from "@/components/ui/input";
import { clock, parseClock } from "@/lib/client/time";
import type { Broll } from "@/lib/edits";
import type { FileRef } from "@/lib/prepare";
import { DEFAULT_BROLL_FRAME, type BrollFrame } from "@/lib/render/settings";

/**
 * Picture controls, in plain words: only what dragging the preview cannot do. Where the box sits and which part of
 * the picture shows are set by dragging it.
 */
const CONTROLS: {
  key: keyof BrollFrame;
  label: string;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  ends: [string, string];
}[] = [
  {
    key: "scale",
    label: "Size",
    min: 0.2,
    max: 1,
    step: 0.01,
    show: (v) => (v >= 0.99 ? "Fills the screen" : `${Math.round(v * 100)}%`),
    ends: ["Small box", "Full screen"],
  },
  {
    key: "zoom",
    label: "Zoom",
    min: 1,
    max: 4,
    step: 0.05,
    show: (v) => `${v.toFixed(1)}×`,
    ends: ["Whole picture", "Closer"],
  },
];

type Props = {
  slide: {
    number: number;
    label: string | null;
    popup: boolean;
    context: string;
  };
  broll: Broll | null;
  format: "short" | "long";
  /** BG cut: the picture always fills the top behind the doctor; the preview shows the doctor cut out in front. */
  bgcut?: { cutout: string } | null;
  background: string;
  rendered: boolean;
  /** Where the b-roll plays now, in recording seconds (null when it is not in the film). */
  shownAt: PlateAt | null;
  /** The words it is timed to ("Diabetes"), when it plays as the doctor says them. */
  cue?: string | null;
  /** Where the planning document puts it, in recording seconds. */
  planned: PlateAt | null;
  /** Added by hand (BG cut without a planning document): its times are its own, there is no planned time. */
  manual?: boolean;
  /** Testimonial told by the doctor: a switch for blurring the faces in this b-roll (off unless turned on). */
  faceBlur?: boolean;
  /** Why it is not in the film (`left`), or why it was shortened, in plain words. */
  note: { text: string; left: boolean } | null;
  onSaveFrame: (
    slide: number,
    frame: BrollFrame & { at: PlateAt | null; hideFaces?: boolean },
  ) => Promise<true | string>;
  onReplace: (slide: number, ref: FileRef) => Promise<boolean>;
  onRemove: (slide: number) => Promise<void>;
};

type Saved = BrollFrame & { at: PlateAt | null; hideFaces?: boolean };

export function BrollSlideCard({
  slide,
  broll,
  format,
  bgcut,
  background,
  rendered,
  shownAt,
  cue,
  planned,
  manual,
  faceBlur,
  note,
  onSaveFrame,
  onReplace,
  onRemove,
}: Props) {
  const stored = broll?.settings as
    | (Partial<BrollFrame> & { at?: PlateAt | null; hideFaces?: boolean })
    | undefined;
  const saved: Saved = {
    ...DEFAULT_BROLL_FRAME,
    ...stored,
    at: stored?.at ?? null,
    ...(faceBlur ? { hideFaces: stored?.hideFaces === true } : {}),
  };
  const [frame, setFrame] = useState<Saved>(saved);
  // The picture can be dragged and zoomed straight away (2026-12-22: no "Move or resize" to press first); the upload opens
  // with "Replace video" / "Add a video".
  const [replacing, setReplacing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [timeError, setTimeError] = useState<string | null>(null);
  // Bumped when the time boxes must show new values (back to the planned time).
  const [timesShown, setTimesShown] = useState(0);
  const auto = useAutosave({
    value: frame,
    saved,
    save: (f) =>
      broll ? onSaveFrame(slide.number, f) : Promise.resolve(true as const),
  });

  // The time boxes show the editor's times, else where it plays now, else where the plan puts it.
  const times = frame.at ?? shownAt ?? planned;
  const setTime = (which: "from" | "to", v: number | null) => {
    if (v === null || !times) return;
    const next = { ...times, [which]: v };
    // A start moved past the end moves the whole video, keeping its length.
    if (which === "from" && next.to - next.from < 0.5)
      next.to = Math.round((v + (times.to - times.from)) * 10) / 10;
    if (next.to - next.from < 0.5)
      return setTimeError(
        "The end must be at least half a second after the start.",
      );
    setTimeError(null);
    setFrame((f) => ({ ...f, at: next }));
  };
  const backToPlan = () => {
    setTimeError(null);
    setFrame((f) => ({ ...f, at: null }));
    setTimesShown((n) => n + 1);
  };

  const picture = bgcut
    ? "Fills the top, behind the doctor"
    : frame.scale >= 0.99
      ? "Fills the whole screen"
      : `A box, ${Math.round(frame.scale * 100)}% of the screen`;
  // BG cut has no size: its picture always fills the top.
  const controls = bgcut ? CONTROLS.filter((c) => c.key !== "scale") : CONTROLS;
  const changed = (
    Object.keys(DEFAULT_BROLL_FRAME) as (keyof BrollFrame)[]
  ).some(
    (key) =>
      (bgcut ? !["scale", "x", "y"].includes(key) : true) &&
      Math.abs(frame[key] - DEFAULT_BROLL_FRAME[key]) > 0.001,
  );

  return (
    <div className="rounded-sm border p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm font-medium">
          {manual ? `B-roll ${slide.number}` : `Slide ${slide.number}`}
        </span>
        {slide.popup && <Badge>Pop-up sticker</Badge>}
        {slide.context && (
          <span
            className="min-w-0 flex-1 truncate text-13 text-muted-foreground"
            title={slide.context}
          >
            “{slide.context}”
          </span>
        )}
      </div>

      {broll?.path && !replacing ? (
        <>
          <div className="mt-4 flex flex-col gap-5 @c2:flex-row">
            <div className="flex shrink-0 flex-col gap-1.5">
              <BrollPreview
                format={format}
                frame={frame}
                bgcut={
                  bgcut && broll
                    ? {
                        cutout: bgcut.cutout,
                        borders: `/api/brolls/${broll.id}/borders`,
                      }
                    : null
                }
                src={`/api/brolls/${broll.id}/media`}
                kind={broll.kind}
                background={background}
                width={format === "short" ? (bgcut ? 200 : 160) : 300}
                onFrame={(f) => setFrame((x) => ({ ...x, ...f }))}
              />
              <p
                className="max-w-75 truncate text-xs text-muted-foreground"
                title={broll.original_name ?? undefined}
              >
                {broll.original_name} ·{" "}
                {broll.kind === "photo"
                  ? "photo"
                  : `${Math.round((broll.duration ?? 0) * 10) / 10} s video`}
              </p>
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-5">
              {/* When it plays */}
              <section className="flex flex-col gap-2">
                <h4 className="flex items-center gap-1.5 text-13 font-medium">
                  <Clock
                    className="size-3.5 text-muted-foreground"
                    aria-hidden
                  />{" "}
                  When it plays
                </h4>
                {shownAt ? (
                  <p className="text-13">
                    Plays from{" "}
                    <b className="tabular-nums">{clock(shownAt.from)}</b> to{" "}
                    <b className="tabular-nums">{clock(shownAt.to)}</b> of the
                    recording
                    <span className="text-muted-foreground">
                      {manual
                        ? ""
                        : frame.at
                          ? " · time you set"
                          : cue
                            ? ` · when the doctor says “${cue}”`
                            : " · as planned"}
                    </span>
                  </p>
                ) : (
                  <p className="flex items-start gap-1.5 text-13 text-warn">
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden
                    />
                    <span>
                      Not in the film right now.{" "}
                      {note?.left ? note.text : "Set a time below."}
                    </span>
                  </p>
                )}
                {shownAt && note && !note.left && (
                  <p className="text-xs text-muted-foreground">{note.text}</p>
                )}
                {times && (
                  <div
                    key={`${frame.at ? `${frame.at.from}-${frame.at.to}` : `${shownAt?.from}-${shownAt?.to}`}-${timesShown}`}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      Start
                      <TimeBox
                        value={times.from}
                        label={`Slide ${slide.number} video starts at`}
                        onCommit={(v) => setTime("from", v)}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                      End
                      <TimeBox
                        value={times.to}
                        label={`Slide ${slide.number} video ends at`}
                        onCommit={(v) => setTime("to", v)}
                      />
                    </label>
                    {frame.at && !manual && (
                      <Button size="sm" variant="ghost" onClick={backToPlan}>
                        <RotateCcw /> Back to the planned time
                      </Button>
                    )}
                  </div>
                )}
                {timeError && (
                  <p className="text-xs text-destructive-hover">{timeError}</p>
                )}
              </section>

              {faceBlur && (
                <section className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Switch
                      id={`blur-${slide.number}`}
                      checked={frame.hideFaces === true}
                      onCheckedChange={(v) =>
                        setFrame((f) => ({ ...f, hideFaces: v }))
                      }
                    />
                    <Label
                      htmlFor={`blur-${slide.number}`}
                      className="text-13 font-medium"
                    >
                      Blur faces
                    </Label>
                  </div>
                </section>
              )}

              {/* Picture */}
              <section className="flex flex-col gap-2">
                <h4 className="flex items-center gap-1.5 text-13 font-medium">
                  <Move
                    className="size-3.5 text-muted-foreground"
                    aria-hidden
                  />{" "}
                  Picture
                </h4>
                <p className="text-13">
                  {picture}
                  {frame.zoom > 1.001
                    ? `, zoomed in ${frame.zoom.toFixed(1)}×`
                    : ""}
                </p>
                {
                  <div className="mt-1 grid gap-x-6 gap-y-4 @c3:grid-cols-2">
                    {controls.map((c) => (
                      <div key={c.key}>
                        <div className="mb-2 flex justify-between gap-2">
                          <Label>{c.label}</Label>
                          <span className="text-13 text-muted-foreground tabular-nums">
                            {c.show(frame[c.key])}
                          </span>
                        </div>
                        <Slider
                          aria-label={c.label}
                          min={c.min}
                          max={c.max}
                          step={c.step}
                          value={[frame[c.key]]}
                          onValueChange={([v]) =>
                            setFrame((f) => ({ ...f, [c.key]: v }))
                          }
                        />
                        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                          <span>{c.ends[0]}</span>
                          <span>{c.ends[1]}</span>
                        </div>
                      </div>
                    ))}
                    {changed && (
                      <div className="@c3:col-span-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setFrame((f) => ({
                              ...DEFAULT_BROLL_FRAME,
                              at: f.at,
                            }))
                          }
                        >
                          <RotateCcw /> Reset picture
                        </Button>
                      </div>
                    )}
                  </div>
                }
              </section>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setReplacing(true)}
                >
                  <RefreshCw /> Replace video
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirm(true)}
                >
                  <Trash2 /> Remove
                </Button>
              </div>
            </div>
          </div>
          <AutosaveBar state={auto} rendered={rendered} />
          <ConfirmDialog
            open={confirm}
            title={
              manual
                ? `Remove b-roll ${slide.number}?`
                : `Remove slide ${slide.number}?`
            }
            description={`${broll.original_name} is taken out of this edit${manual ? "" : `, and slide ${slide.number} is taken off its panel in the planning document`}. The doctor stays on screen there instead.`}
            confirmLabel="Remove"
            onClose={() => setConfirm(false)}
            onConfirm={() => onRemove(slide.number)}
          />
        </>
      ) : !broll?.path && !adding ? (
        // Planned but not added yet (forgotten when the edit was made): its planned time, and add it from here.
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Badge tone="warn">No video yet</Badge>
          {planned && (
            <span className="text-13 tabular-nums">
              {clock(planned.from, false)}–{clock(planned.to, false)}
            </span>
          )}
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add a video
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
              <Trash2 /> Not needed
            </Button>
          </div>
          <ConfirmDialog
            open={confirm}
            title={`Remove slide ${slide.number}?`}
            description={`Slide ${slide.number} is taken off its panel in the planning document, and the doctor stays on screen there.`}
            confirmLabel="Remove slide"
            onClose={() => setConfirm(false)}
            onConfirm={() => onRemove(slide.number)}
          />
        </div>
      ) : (
        <div className="mt-3">
          <BrollAdd
            onReady={async (ref) => {
              const ok = await onReplace(slide.number, ref);
              if (ok) {
                setReplacing(false);
                setAdding(false);
              }
              return ok;
            }}
            onCancel={() => (setReplacing(false), setAdding(false))}
          />
        </div>
      )}
    </div>
  );
}

/**
 * A time ("0:20", "1:05.5") that takes effect when the editor presses Enter or leaves the box, so half-typed times
 * ("0", "0:2") are never used. A time it cannot read turns red and goes back to the last good one.
 */
export function TimeBox({
  value,
  label,
  onCommit,
}: {
  value: number;
  label: string;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState(clock(value));
  const [bad, setBad] = useState(false);
  const commit = () => {
    const v = parseClock(text);
    if (v === null) {
      setBad(true);
      setText(clock(value));
      return;
    }
    setBad(false);
    if (Math.abs(v - value) > 0.04) onCommit(v);
  };
  return (
    <Input
      value={text}
      aria-label={label}
      aria-invalid={bad}
      className="w-24 font-mono text-13 tabular-nums"
      onChange={(e) => (setText(e.target.value), setBad(false))}
      onBlur={commit}
      onKeyDown={(e) =>
        e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()
      }
    />
  );
}
