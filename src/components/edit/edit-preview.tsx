"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import type { FullEdit } from "@/hooks/use-edit";
import { clock } from "@/lib/client/time";
import type { Preview, PreviewAt } from "@/lib/preview";
import type { Timeline } from "@/lib/render/timeline";

/** The editing tabs say what is being worked on; the preview goes there (the user, 2026-12-22). */
const PreviewContext = createContext<(at: PreviewAt) => void>(() => {});
/** Shows a moment in the preview beside the tabs: `{ raw }` seconds of the recording, or `{ film }` of the film. */
export const useShowInPreview = () => useContext(PreviewContext);
/** Whether the preview beside the tabs is there (full page), so a tab need not show a picture of its own. */
const PreviewOnContext = createContext(false);
export const usePagePreview = () => useContext(PreviewOnContext);

/** How long after the last change the preview is made again (a run of changes makes one). */
const SETTLE = 1500;

const filmLength = (t: Timeline | null) =>
  t ? t.duration + (t.myth?.cards ?? []).reduce((s, c) => s + c.length, 0) : 0;

/**
 * Beside the editing tabs: a few seconds of the film round the moment being worked on, made as the film is made, so
 * it looks and sounds as the finished video will. Made again after each change.
 */
export function PreviewProvider({
  edit,
  children,
  off = false,
}: {
  edit: FullEdit;
  children: (preview: ReactNode) => ReactNode;
  off?: boolean;
}) {
  const timeline = edit.timeline as Timeline | null;
  const total = filmLength(timeline);
  const [at, setAt] = useState<PreviewAt>(() => ({ film: Math.min(2, total) }));
  const [shown, setShown] = useState<Preview | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready =
    !off &&
    !!edit.recording?.path &&
    !!timeline &&
    edit.status !== "preparing" &&
    edit.status !== "rendering" &&
    !!edit.hospital;
  // Everything that changes the film: a new value makes the preview again.
  const version = useMemo(
    () =>
      JSON.stringify([
        edit.settings,
        edit.plan,
        edit.speaker,
        edit.hospital,
        edit.thumbnail_path,
        edit.brolls.map((b) => [b.slide, b.path, b.settings]),
        edit.recording?.id,
      ]),
    [edit],
  );
  const asked = useRef(0);

  useEffect(() => {
    if (!ready) return;
    const n = ++asked.current;
    const t = setTimeout(async () => {
      setMaking(true);
      setError(null);
      const res = await fetch(`/api/edits/${edit.id}/preview`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(at),
      }).catch(() => null);
      // A later moment or change was asked for meanwhile: its answer is the one shown.
      if (n !== asked.current) return;
      const body = (await res?.json().catch(() => ({}))) as Preview & {
        error?: string;
      };
      setMaking(false);
      if (!res?.ok)
        return setError(
          body?.error ?? "The preview could not be made. Try again.",
        );
      setShown(body);
    }, SETTLE);
    return () => clearTimeout(t);
  }, [at, version, ready, edit.id]);

  const show = useCallback(
    (next: PreviewAt) =>
      setAt((cur) =>
        cur.raw === next.raw && cur.film === next.film ? cur : next,
      ),
    [],
  );
  // Where the slider is: the moment chosen on it, else the middle of what is shown.
  const position = at.film ?? (shown ? shown.start + 2 : 0);
  // The moment the still shows (chosen by the server: the slider's, or just after what is worked on starts).
  const moment = shown?.moment ?? position;

  const panel = (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Preview</CardTitle>
        <CardAction>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Make the preview again"
            disabled={!ready || making}
            onClick={() => setAt((a) => ({ ...a }))}
          >
            <RefreshCw className={making ? "animate-spin" : undefined} />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <div
          className={`relative overflow-hidden rounded-sm bg-black ${edit.format === "long" ? "aspect-video" : "mx-auto aspect-[9/16] w-full max-w-[340px]"}`}
        >
          {shown && (
            // A still of the moment worked on, not playing (the user, 2026-12-22): the clip is held at that moment.
            <video
              key={shown.url}
              src={shown.url}
              muted
              playsInline
              preload="auto"
              className="size-full object-contain"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                v.currentTime = Math.min(
                  Math.max(0, moment - shown.start),
                  Math.max(0, v.duration - 0.05),
                );
              }}
            />
          )}
          {(making || !shown) && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 p-4 text-center text-13 text-white"
              role="status"
            >
              {!ready ? (
                edit.status === "preparing" || edit.status === "rendering" ? (
                  "Back when the edit is ready."
                ) : !edit.hospital ? (
                  "Choose the hospital first."
                ) : (
                  "No recording yet."
                )
              ) : error ? (
                <>
                  {error}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAt((a) => ({ ...a }))}
                  >
                    Try again
                  </Button>
                </>
              ) : (
                <>
                  <Loader2 className="size-5 animate-spin" /> Making the
                  preview…
                </>
              )}
            </div>
          )}
        </div>
        {total > 0 && (
          <div className="flex items-center gap-3">
            <Slider
              aria-label="Moment to preview"
              min={0}
              max={Math.max(1, Math.round(total * 10) / 10)}
              step={0.1}
              value={[Math.min(position, total)]}
              disabled={!ready}
              onValueChange={([v]) => setAt({ film: v })}
            />
            <span className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {clock(shown ? Math.min(moment, shown.end) : position, false)}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
  return (
    <PreviewContext.Provider value={show}>
      <PreviewOnContext.Provider value={ready}>
        {children(panel)}
      </PreviewOnContext.Provider>
    </PreviewContext.Provider>
  );
}
