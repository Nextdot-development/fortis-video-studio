"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { AutosaveBar } from "@/components/autosave-bar";
import { ColourCompare } from "@/components/edit-panel/colour-compare";
import { useShowInPreview } from "@/components/edit/edit-preview";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import type { Edit } from "@/lib/edits";
import { clock } from "@/lib/client/time";
import {
  COLOUR_KEYS,
  DEFAULT_COLOUR,
  effectiveColour,
  MAX_ENHANCE,
  withDefaults,
  type Colour,
} from "@/lib/render/settings";
import { cn } from "@/lib/utils";

type Measured = Pick<
  Colour,
  | "autoTemperature"
  | "autoExposure"
  | "autoContrast"
  | "autoSaturation"
  | "autoBlacks"
>;

const SLIDERS: {
  key: keyof Colour;
  label: string;
  left: string;
  right: string;
  min: number;
}[] = [
  {
    key: "temperature",
    label: "Temperature (white balance)",
    left: "Cooler",
    right: "Warmer",
    min: -1,
  },
  {
    key: "exposure",
    label: "Exposure",
    left: "Darker",
    right: "Brighter",
    min: -1,
  },
  {
    key: "contrast",
    label: "Contrast",
    left: "Flatter",
    right: "Punchier",
    min: -1,
  },
  {
    key: "saturation",
    label: "Saturation",
    left: "Less colour",
    right: "More colour",
    min: -1,
  },
  {
    key: "blacks",
    label: "Blacks (shadows)",
    left: "As recorded",
    right: "Deeper",
    min: 0,
  },
  {
    key: "smooth",
    label: "Smoothness (skin)",
    left: "Natural",
    right: "Smoother",
    min: 0,
  },
];

type Props = {
  edit: FullEdit;
  save: (patch: Partial<Edit>) => Promise<true | string>;
};

const shown100 = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`;

/** Grade of the doctor only. The preview is graded by the same filter as the render. */
export function ColourTab({ edit, save }: Props) {
  const saved = withDefaults(edit.settings as never).colour;
  const [colour, setColour] = useState<Colour>(saved);
  const [shown, setShown] = useState<Colour>(saved);
  const duration = edit.recording?.duration ?? 2;
  const [t, setT] = useState(Math.min(duration / 3, 20));
  // The big preview beside the tabs goes to the same moment (a moment of the recording).
  const showInPreview = useShowInPreview();
  useEffect(() => showInPreview({ raw: t }), [t, showInPreview]);
  const auto = useAutosave({
    value: colour,
    saved,
    save: (c) => save({ settings: { colour: c } }),
  });
  const graded =
    Object.values(effectiveColour(colour)).some((v) => Math.abs(v) > 0.001) ||
    colour.smooth > 0;
  const measured = !!(
    colour.autoExposure ||
    colour.autoContrast ||
    colour.autoSaturation ||
    colour.autoTemperature ||
    colour.autoBlacks
  );
  const hasRaw = !!edit.recording?.path;
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceNote, setEnhanceNote] = useState<string | null>(null);

  // Set once the shot was measured in this visit and found to need nothing, so it is not measured again.
  const [checked, setChecked] = useState(false);

  /**
   * Measures the shot (the first time Enhance is moved) and stores the correction; the strength stays where the
   * editor put it. The editor's own sliders are left as they are.
   */
  async function measure() {
    setEnhancing(true);
    setEnhanceNote(null);
    const res = await fetch(`/api/edits/${edit.id}/enhance`, {
      cache: "no-store",
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    setEnhancing(false);
    if (!res?.ok)
      return setEnhanceNote(
        body.error ?? "The recording could not be measured. Try again.",
      );
    const s = body.colour as Pick<
      Colour,
      "temperature" | "exposure" | "contrast" | "saturation" | "blacks"
    >;
    const auto: Measured = {
      autoTemperature: s.temperature,
      autoExposure: s.exposure,
      autoContrast: s.contrast,
      autoSaturation: s.saturation,
      autoBlacks: s.blacks ?? 0,
    };
    const nothing = Object.values(auto).every((v) => v === 0);
    setChecked(nothing);
    setColour((c) => ({ ...c, ...auto, enhance: nothing ? 0 : c.enhance }));
    setEnhanceNote(
      nothing
        ? "This shot already matches the channel's look, so there is nothing to change."
        : null,
    );
  }
  const setEnhance = (v: number) => {
    setColour((c) => ({ ...c, enhance: v }));
    if (v > 0 && !measured && !enhancing && !checked && hasRaw) void measure();
  };

  useEffect(() => {
    const timer = setTimeout(() => setShown(colour), 250);
    return () => clearTimeout(timer);
  }, [colour]);

  const url = (c: Colour, full = false) =>
    `/api/edits/${edit.id}/frame?t=${t.toFixed(1)}&${new URLSearchParams(COLOUR_KEYS.map((k) => [k, String(c[k])]))}${full ? "&full=1" : ""}`;
  const frame =
    edit.format === "short"
      ? "aspect-[9/16] h-80"
      : "aspect-video w-full max-w-xs";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Colour</CardTitle>
        <CardAction>
          <Badge tone={graded ? "info" : "idle"}>
            {graded ? "Graded" : "No grading"}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className="grid gap-8 @c2:grid-cols-[auto_minmax(0,1fr)]">
          {/* The pictures and their moment stay in view while the sliders beside them are moved. */}
          <div className="flex flex-col gap-4 @c2:sticky @c2:top-20 @c2:self-start">
            {hasRaw ? (
              <ColourCompare
                pictures={[
                  { label: "Before", src: (full) => url(DEFAULT_COLOUR, full) },
                  { label: "After", src: (full) => url(shown, full) },
                ]}
                frame={
                  edit.format === "short"
                    ? { w: 180, h: 320 }
                    : { w: 320, h: 180 }
                }
                wide={edit.format !== "short"}
              />
            ) : (
              <div
                className={cn(
                  frame,
                  "flex items-center justify-center rounded-sm bg-muted p-4 text-center text-13 text-muted-foreground",
                )}
              >
                No preview: the raw recording was deleted
              </div>
            )}
            {hasRaw && (
              <div className="w-full">
                <div className="mb-2 flex justify-between">
                  <Label>Preview moment</Label>
                  <span className="text-13 text-muted-foreground tabular-nums">
                    {clock(t)}
                  </span>
                </div>
                <Slider
                  aria-label="Preview moment"
                  min={0}
                  max={Math.max(1, duration - 0.5)}
                  step={0.5}
                  value={[t]}
                  onValueChange={([v]) => setT(v)}
                />
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <div className="grid max-w-xl gap-x-8 gap-y-6">
              {(hasRaw || measured) && (
                <div
                  onDoubleClick={() => setEnhance(0)}
                  title="Double-click to reset"
                >
                  <div className="mb-2 flex justify-between">
                    <Label>Channel look</Label>
                    <span className="flex items-center gap-1.5 text-13 text-muted-foreground tabular-nums">
                      {enhancing && (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden
                        />
                      )}
                      {Math.round(colour.enhance * 100)}%
                    </span>
                  </div>
                  <Slider
                    aria-label="Channel look"
                    min={0}
                    max={MAX_ENHANCE}
                    step={0.05}
                    value={[colour.enhance]}
                    onValueChange={([v]) => setEnhance(v)}
                  />
                  <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>Off</span>
                    <span>Stronger</span>
                  </div>
                  {(enhancing || enhanceNote) && (
                    <p
                      className="mt-1.5 text-xs text-muted-foreground"
                      role="status"
                    >
                      {enhancing ? "Measuring the shot…" : enhanceNote}
                    </p>
                  )}
                </div>
              )}
              {SLIDERS.map((s) => (
                <div
                  key={s.key}
                  onDoubleClick={() => setColour((c) => ({ ...c, [s.key]: 0 }))}
                  title="Double-click to reset"
                >
                  <div className="mb-2 flex justify-between">
                    <Label>{s.label}</Label>
                    <span className="text-13 text-muted-foreground tabular-nums">
                      {s.min === 0
                        ? Math.round(colour[s.key] * 100)
                        : shown100(colour[s.key])}
                    </span>
                  </div>
                  <Slider
                    aria-label={s.label}
                    min={s.min}
                    max={1}
                    step={0.01}
                    value={[colour[s.key]]}
                    onValueChange={([v]) =>
                      setColour((c) => ({ ...c, [s.key]: v }))
                    }
                  />
                  <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>{s.left}</span>
                    <span>{s.right}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-13 text-muted-foreground">
              {!hasRaw &&
                "The raw recording of this edit was deleted earlier, so the film can’t be rendered again and changes here won’t reach it."}
            </p>
          </div>
        </div>
        <AutosaveBar
          state={auto}
          rendered={edit.status === "done"}
          onReset={() => setColour(DEFAULT_COLOUR)}
          resetLabel="Reset all"
        />
      </CardContent>
    </Card>
  );
}
