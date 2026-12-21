"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Headphones, Loader2, Pencil, Scissors } from "lucide-react";
import { AutosaveBar } from "@/components/autosave-bar";
import { AddCut } from "@/components/edit-panel/add-cut";
import { CutTimes } from "@/components/edit-panel/cut-times";
import { TranscriptView, wordsBetween } from "@/components/edit-panel/transcript-view";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import { useAutosave } from "@/hooks/use-autosave";
import type { Edit } from "@/lib/edits";
import { clock } from "@/lib/client/time";
import { cutsOf, isKept, restore, togglePause, toggleWords, type Cut } from "@/lib/render/cuts";
import { applyTidy, findTidyCuts, settleWords, TIDY_LABEL, tidyKindOf, type TidyKind } from "@/lib/render/tidy";
import type { Segment, Timeline } from "@/lib/render/timeline";
import { languageName, spokenLanguageOf } from "@/lib/subtitle-language";

type Spoken = { start: number; end: number };
type Props = {
  edit: FullEdit;
  save: (patch: Partial<Edit>) => Promise<true | string>;
  reload: () => Promise<void> | void;
};

const id = (c: Cut) => `${c.from}-${c.to}`;

export function CutsTab({ edit, save, reload }: Props) {
  const timeline = edit.timeline as Timeline | null;
  const duration = edit.recording?.duration ?? 0;
  const cuts = useMemo(
    () => (timeline ? cutsOf(timeline.segments, duration) : []),
    [timeline, duration],
  );
  // Cuts the editor switched off; once saved they are part of the film again and leave this list.
  const [restored, setRestored] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  // The cut whose times are open for editing, and what happened to the last change.
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const stopAt = useRef<number | null>(null);
  const custom = !!(edit.settings as { segments?: unknown }).segments;
  const isMyth = edit.kind === "myth-fact";
  // Myth vs Fact: told by the doctor's voice; only the doctor is heard.
  const others = (isMyth && edit.recording?.analysis?.speakers) || edit.recording?.analysis?.others;
  const pausesHeard = edit.recording?.analysis?.pauses;
  const words = useMemo(() => {
    const w = edit.recording?.transcript;
    return w ? settleWords(w, pausesHeard ?? []) : null;
  }, [edit.recording?.transcript, pausesHeard]);
  const marathi = !!edit.recording?.transcript?.some((w) => w.lang === "mr");
  const translated = spokenLanguageOf(edit.recording?.transcript) !== null;
  // Spoken in Hindi or Marathi: the transcript is the English translation; the words as spoken are shown below it.
  const spokenIn = spokenLanguageOf(edit.recording?.transcript) ?? "hi";
  const spokenName = languageName(spokenIn);
  // Words clicked in the transcript: cut or put back at once on screen, saved a moment after the last click.
  const [pending, setPending] = useState<Segment[] | null>(null);
  const [anchor, setAnchor] = useState<{ index: number; keep: boolean; hindi: boolean } | null>(null);
  // Speech in Hindi or Marathi is shown as spoken too, beside its English. Written once for a recording (minutes).
  const nativeWords = edit.recording?.analysis?.native?.[spokenIn];
  const hindi = useMemo(() => (translated && nativeWords?.length ? settleWords(nativeWords, pausesHeard ?? []) : null), [nativeWords, pausesHeard, translated]);
  const [hindiNote, setHindiNote] = useState<string | null>(null);
  const canWriteHindi = translated && !hindi && !!edit.recording?.path;
  const writeHindi = useCallback(async () => {
    const res = await fetch(`/api/edits/${edit.id}/transcript?spoken=${spokenIn}`, { method: "POST" }).catch(() => null);
    if (res?.ok) {
      setHindiNote(null);
      await reload();
    } else setHindiNote((res && (await res.json().catch(() => ({}))).error) || `The ${spokenName} transcript could not be written. Try again.`);
  }, [edit.id, reload, spokenIn, spokenName]);
  // Asked for once when the tab opens; the server runs one job however often it is asked.
  const askedHindi = useRef(false);
  useEffect(() => {
    if (!canWriteHindi || askedHindi.current) return;
    askedHindi.current = true;
    void writeHindi();
  }, [canWriteHindi, writeHindi]);
  const [wordNote, setWordNote] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState<string | null>(null);
  const pauses = useMemo(() => edit.recording?.analysis?.pauses ?? [], [edit.recording?.analysis?.pauses]);
  const tidyOn = (edit.settings as { tidy?: boolean }).tidy !== false;
  const extraOn = (edit.settings as { extraFillers?: boolean }).extraFillers === true;
  const tightOn = (edit.settings as { tightPauses?: boolean }).tightPauses === true;
  // What each cut is, judged from the words it takes out (long pause, filler, repeat, false start).
  const kinds = useMemo(() => new Map(cuts.map((c) => [id(c), words && c.label === "Cut" ? tidyKindOf(c, words, others) : null])), [cuts, words, others]);
  const tidied = cuts.filter((c) => kinds.get(id(c)) && !(isMyth && kinds.get(id(c)) === "other-voice"));
  const tally = (Object.keys(TIDY_LABEL) as TidyKind[])
    .map((k) => [k, tidied.filter((c) => kinds.get(id(c)) === k).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${TIDY_LABEL[k].toLowerCase()}${n > 1 ? (k === "repeat" ? "" : "s") : ""}`);
  // The latest of what the saves below work from: a click waits for the one before it to be saved, then uses what
  // that save brought back.
  const snap = { timeline, tidied, custom, tidyOn, extraOn, tightOn };
  const latest = useRef(snap);
  useEffect(() => {
    latest.current = snap;
  });
  /**
   * Switches the tidying on or off. With cuts made by hand, those are kept and only the tidy cuts are taken out
   * again or put back; otherwise the timeline is rebuilt with or without them.
   */
  const saveTidy = useCallback(
    async (on: boolean): Promise<true | string> => {
      const { timeline, tidied, custom, extraOn, tightOn } = latest.current;
      if (!timeline) return true;
      let segments: Segment[] | undefined;
      if (custom && on && words) segments = applyTidy(timeline.segments, findTidyCuts(words, pauses, timeline.segments, { extraFillers: extraOn, tightPauses: tightOn, others }));
      if (custom && !on) segments = restore(timeline.segments, tidied);
      return save({ settings: { tidy: on, ...(segments ? { segments } : {}) } });
    },
    [words, pauses, others, save],
  );
  /**
   * The tidy cuts found again with other options (also cut like, so, you know …; cut every pause). With cuts made by
   * hand, those stay: the tidy cuts are put back and found again.
   */
  const saveOption = useCallback(
    async (patch: { extraFillers?: boolean; tightPauses?: boolean }): Promise<true | string> => {
      const { timeline, tidied, custom, tidyOn, extraOn, tightOn } = latest.current;
      if (!timeline) return true;
      let segments: Segment[] | undefined;
      if (custom && tidyOn && words) {
        const untidied = restore(timeline.segments, tidied);
        segments = applyTidy(untidied, findTidyCuts(words, pauses, untidied, { extraFillers: patch.extraFillers ?? extraOn, tightPauses: patch.tightPauses ?? tightOn, others }));
      }
      return save({ settings: { ...patch, ...(segments ? { segments } : {}) } });
    },
    [words, pauses, others, save],
  );
  // Each switch flips at once; the change is saved in the background (useInstantToggle).
  const [tidyShown, setTidy, tidyBusy] = useInstantToggle(tidyOn, saveTidy);
  const [extraShown, setExtra] = useInstantToggle(extraOn, useCallback((on: boolean) => saveOption({ extraFillers: on }), [saveOption]));
  const [tightShown, setTight] = useInstantToggle(tightOn, useCallback((on: boolean) => saveOption({ tightPauses: on }), [saveOption]));
  /** A pause clicked in the transcript: cut down to a breath, or put back. */
  const clickPause = (list: Spoken[], index: number) => {
    if (!timeline) return;
    setPending(togglePause(pending ?? timeline.segments, list, index));
  };
  /** A word clicked: cut it if it is in the film, put it back if it is cut; Shift+click, every word from the last one. */
  const clickWord = (list: Spoken[], w: Spoken, index: number, range: boolean) => {
    if (!timeline) return;
    const inHindi = list === hindi;
    const segs = pending ?? timeline.segments;
    if (range && anchor && anchor.hindi === inHindi) {
      setPending(toggleWords(segs, list, anchor.index, index, anchor.keep));
      setAnchor({ index, keep: anchor.keep, hindi: inHindi });
      return;
    }
    const keep = !isKept(segs, w);
    setPending(toggleWords(segs, list, index, index, keep));
    setAnchor({ index, keep, hindi: inHindi });
  };
  // Saved 0.8 s after the last click, so a run of clicks is one change.
  // One save at a time, in order; words clicked while one runs stay as clicked and are saved after it.
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const unsaved = useRef<Segment[] | null>(null);
  const saveWords = useCallback(
    (segments: Segment[]) => {
      unsaved.current = null;
      setWordNote("Saving…");
      saves.current = saves.current.then(async () => {
        const r = await save({ settings: { segments } });
        setWordNote(r === true ? "Saved." : r);
        if (r === true) setPending((p) => (p === segments ? null : p));
      });
    },
    [save],
  );
  useEffect(() => {
    if (!pending) return;
    unsaved.current = pending;
    const t = setTimeout(() => saveWords(pending), 800);
    return () => clearTimeout(t);
  }, [pending, saveWords]);
  // Closed within that moment: saved at once.
  useEffect(
    () => () => {
      if (unsaved.current) saveWords(unsaved.current);
    },
    [saveWords],
  );
  async function transcribeNow(again = false, language?: string) {
    setTranscribing("Transcribing the recording… this takes about a third of its length.");
    const res = await fetch(`/api/edits/${edit.id}/transcript${again ? `?again=1${language ? `&language=${language}` : ""}` : ""}`, { method: "POST" }).catch(() => null);
    if (res?.ok) {
      setTranscribing(null);
      await reload();
    } else setTranscribing((res && (await res.json().catch(() => ({}))).error) || "The recording could not be transcribed. Try again.");
  }

  const auto = useAutosave({
    value: restored,
    saved: [] as string[],
    save: async (ids) => {
      if (!timeline) return true;
      const result = await save({
        settings: {
          segments: restore(
            timeline.segments,
            cuts.filter((c) => ids.includes(id(c))),
          ),
        },
      });
      if (result === true)
        setRestored((r) => r.filter((x) => !ids.includes(x)));
      return result;
    },
  });

  /** Plays the raw recording around a range, so you hear where it starts and stops. */
  const listenTo = (from: number, to: number) => {
    const el = audio.current;
    if (!el) return;
    el.currentTime = Math.max(0, from - 1.5);
    stopAt.current = Math.min(duration, to + 1.5);
    void el.play();
  };
  const listen = (c: Cut) => listenTo(c.from, c.to);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cuts</CardTitle>
        <CardDescription>
          Every cut sits in a pause. Switch a cut off to put that part back in
          the film, or add your own below.
          {timeline &&
            ` Kept: ${clock(timeline.duration)} of ${clock(duration)}.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {edit.recording?.path && (
          <audio
            ref={audio}
            src={`/api/edits/${edit.id}/raw`}
            preload="none"
            onTimeUpdate={(e) => {
              if (
                stopAt.current !== null &&
                e.currentTarget.currentTime >= stopAt.current
              ) {
                e.currentTarget.pause();
                stopAt.current = null;
              }
            }}
          />
        )}
        {timeline && (
          <div className="mb-4 flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
            <div>
              <Label htmlFor="tidy">Tidy the speech</Label>
              <p className="text-13 text-muted-foreground">
                {!words
                  ? "Shortens long pauses and cuts fillers (um, uh), repeated words, false starts and anyone prompting off camera. Needs the transcript below."
                  : tidyBusy
                    ? tidyShown
                      ? "Tidying…"
                      : "Putting the tidy cuts back…"
                    : tidyOn && tally.length
                    ? `Took out ${tally.join(", ")}: ${tidied.reduce((a, c) => a + c.to - c.from, 0).toFixed(1)} s. Switch a cut off below to keep it.`
                    : tidyOn
                      ? "Nothing to tidy: no long pauses, fillers or repeats in the kept parts."
                      : `Off: long pauses, fillers, repeated words and false starts stay in.${isMyth ? " Voices other than the doctor's are always cut." : ""}`}
              </p>
            </div>
            <Switch id="tidy" checked={tidyShown && !!words} disabled={!words} onCheckedChange={setTidy} />
          </div>
        )}
        {timeline && words && tidyShown && (
          <div className="mb-4 flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
            <div>
              <Label htmlFor="extra-fillers">Also cut “like”, “so”, “you know”</Label>
              <p className="text-13 text-muted-foreground">
                And “basically”, “actually”, “kind of”. Off by default: they often carry meaning. A single word goes only next to a comma
                (“so, the patient”); “you know” and “kind of” always.
              </p>
            </div>
            <Switch id="extra-fillers" checked={extraShown} onCheckedChange={setExtra} />
          </div>
        )}
        {timeline && words && tidyShown && (
          <div className="mb-4 flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
            <div>
              <Label htmlFor="tight-pauses">Cut every pause</Label>
              <p className="text-13 text-muted-foreground">
                Every pause of 0.3 s or more down to a quick breath (about 0.15 s), for a tighter film. Off: only pauses over 0.7 s are shortened, to
                about 0.35 s. Single pauses can be cut or put back in the transcript below.
              </p>
            </div>
            <Switch id="tight-pauses" checked={tightShown} onCheckedChange={setTight} />
          </div>
        )}
        {!timeline ? (
          <p className="text-sm text-muted-foreground">
            The cuts appear once the recording is prepared.
          </p>
        ) : cuts.length ? (
          <ul className="rounded-sm border">
            {cuts.map((c) => (
              <li
                key={id(c)}
                className="flex flex-wrap items-center gap-3 border-b px-3.5 py-2 text-sm last:border-b-0"
              >
                <Scissors className="size-4 shrink-0 text-muted-foreground" />
                <span className="w-28 text-muted-foreground">{TIDY_LABEL[kinds.get(id(c)) as TidyKind] ?? c.label}</span>
                {editing === id(c) ? (
                  <CutTimes
                    cut={c}
                    segments={timeline.segments}
                    duration={duration}
                    pauses={edit.recording?.analysis?.pauses ?? []}
                    onSave={(segments) => save({ settings: { segments } })}
                    onDone={(message) => {
                      setEditing(null);
                      setNote(message);
                    }}
                  />
                ) : (
                  <>
                    <span className="font-mono text-13 tabular-nums">
                      {clock(c.from)} – {clock(c.to)}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {(c.to - c.from).toFixed(1)} s
                    </span>
                    {words && wordsBetween(words, c.from, c.to) && (
                      <span className="order-last line-clamp-2 basis-full pl-7 text-13 text-muted-foreground italic">
                        “{wordsBetween(words, c.from, c.to)}”
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => (setEditing(id(c)), setNote(null))}
                        disabled={restored.includes(id(c))}
                        aria-label={`Change the times of the cut ${clock(c.from)} to ${clock(c.to)}`}
                      >
                        <Pencil />
                      </Button>
                      {edit.recording?.path && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => listen(c)}
                        >
                          <Headphones /> Listen
                        </Button>
                      )}
                      <Switch
                        checked={!restored.includes(id(c))}
                        onCheckedChange={(on) =>
                          setRestored((r) =>
                            on ? r.filter((x) => x !== id(c)) : [...r, id(c)],
                          )
                        }
                        aria-label={`Cut ${clock(c.from)} to ${clock(c.to)}`}
                      />
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-sm border px-3.5 py-6 text-center text-sm text-muted-foreground">
            Nothing is cut: the whole recording is in the film.
          </p>
        )}
        {note && (
          <p className="mt-2 text-13 text-muted-foreground" role="status">
            {note}
          </p>
        )}
        {timeline && (
          <div className="mt-4 flex flex-col gap-2">
            <Label>Transcript</Label>
            {words ? (
              <>
                {marathi && <p className="text-13 text-muted-foreground">Written in Marathi: choose Transcribe again › Spoken in Marathi for the English.</p>}
                {translated && <p className="text-13 font-medium">English (translated) · used for the subtitles</p>}
                <TranscriptView
                  words={words}
                  segments={pending ?? timeline.segments}
                  anchor={anchor && !anchor.hindi ? anchor.index : null}
                  onWord={(w, i, range) => clickWord(words, w, i, range)}
                  onPause={(i) => clickPause(words, i)}
                />
                {translated && (hindi || canWriteHindi) && (
                  <>
                    <p className="mt-2 text-13 font-medium">{spokenName} (as spoken)</p>
                    {hindi ? (
                      <TranscriptView
                        lang={spokenIn}
                        words={hindi}
                        segments={pending ?? timeline.segments}
                        anchor={anchor?.hindi ? anchor.index : null}
                        onWord={(w, i, range) => clickWord(hindi, w, i, range)}
                        onPause={(i) => clickPause(hindi, i)}
                      />
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 rounded-sm border bg-card p-3.5 text-13 text-muted-foreground" role="status">
                        {hindiNote ? (
                          <>
                            {hindiNote}
                            <Button variant="outline" size="sm" onClick={() => (setHindiNote(null), void writeHindi())}>
                              Try again
                            </Button>
                          </>
                        ) : (
                          <>
                            <Loader2 className="size-4 animate-spin" /> Writing the {spokenName}…
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-13 text-muted-foreground" role="status">
                    {transcribing ?? (pending ? "Saving in a moment…" : wordNote)}
                  </p>
                  {edit.recording?.path && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" disabled={!!transcribing?.startsWith("Transcribing")}>
                          {transcribing?.startsWith("Transcribing") && <Loader2 className="animate-spin" />} Transcribe again
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => void transcribeNow(true)}>Find the language</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void transcribeNow(true, "en")}>Spoken in English</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void transcribeNow(true, "hi")}>Spoken in Hindi (written in English)</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void transcribeNow(true, "mr")}>Spoken in Marathi (written in English)</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </>
            ) : edit.recording?.path ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" onClick={() => void transcribeNow()} disabled={!!transcribing && transcribing.startsWith("Transcribing")}>
                  {transcribing?.startsWith("Transcribing") && <Loader2 className="animate-spin" />} Transcribe the recording
                </Button>
                <p className="text-13 text-muted-foreground" role="status">
                  {transcribing ?? "See the words, and which ones each cut removes."}
                </p>
              </div>
            ) : (
              <p className="text-13 text-muted-foreground">No transcript: the raw recording was deleted.</p>
            )}
          </div>
        )}
        {timeline && (
          <div className="mt-4">
            <AddCut
              initialFrom={null}
              initialTo={null}
              segments={timeline.segments}
              duration={duration}
              pauses={edit.recording?.analysis?.pauses ?? []}
              canListen={!!edit.recording?.path}
              onListen={listenTo}
              onSave={(segments) => save({ settings: { segments } })}
            />
          </div>
        )}
        <AutosaveBar
          state={auto}
          rendered={edit.status === "done"}
          onReset={custom ? () => setConfirmReset(true) : undefined}
          resetLabel="Back to the planning document"
        />
        <ConfirmDialog
          open={confirmReset}
          title="Go back to the planning document’s cuts?"
          description="Every part you put back by hand is cut again, exactly as the planning document says."
          confirmLabel="Use the document’s cuts"
          destructive={false}
          onClose={() => setConfirmReset(false)}
          onConfirm={async () => {
            if ((await save({ settings: { segments: null } })) === true)
              setRestored([]);
          }}
        />
      </CardContent>
    </Card>
  );
}
