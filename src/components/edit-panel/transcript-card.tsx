"use client";

import { useState } from "react";
import { Loader2, Pencil, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/textarea";
import type { FullEdit } from "@/hooks/use-edit";
import { formatTime } from "@/lib/plan/time";
import { languageName, spokenLanguageOf } from "@/lib/subtitle-language";
import { captionWordsOf } from "@/lib/transcript-edit";
import { cleanWords } from "@/lib/transcript-clean";

type Word = { text: string; start: number; end: number };
export type TranscriptLine = { from: number; to: number; text: string; first: number; count: number };

/** A new line after a full stop, question or exclamation mark, a pause of this long, or this many words. */
const LINE = { pause: 0.7, words: 14 };

/** The transcript as lines of speech, each with the recording time it is said and which words it holds. */
export function transcriptLines(words: Word[]): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  let first = 0;
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) lines.push({ from: cur[0].start, to: cur.at(-1)!.end, text: cur.map((w) => w.text.trim()).join(" "), first, count: cur.length });
    first += cur.length;
    cur = [];
  };
  for (const w of words) {
    const prev = cur.at(-1);
    if (prev && (/[.?!।]["”’)]?$/.test(prev.text.trim()) || w.start - prev.end > LINE.pause || cur.length >= LINE.words)) flush();
    cur.push(w);
  }
  flush();
  return lines;
}

/**
 * BG cut's and Myth vs Fact's captions come from what the doctor says: the transcript, line by line, with recording times. A line can be
 * corrected (a misheard word, a name); the captions use the corrected words, each timed to the voice again.
 */
export function TranscriptCard({ edit, onChanged }: { edit: FullEdit; onChanged: () => void }) {
  const words = captionWordsOf(edit.settings, edit.recording?.transcript);
  // Spoken in Hindi or Marathi: the subtitles are its English translation (the words as spoken are in the Cuts tab).
  const spoken = spokenLanguageOf(edit.recording?.transcript);
  const corrected = Array.isArray((edit.settings as { captions?: unknown } | null)?.captions);
  // Shown as the captions read (no filler sounds, "I", capitals, British spelling); edits still address the words as stored.
  const lines = words?.length ? transcriptLines(words).map((l) => ({ ...l, text: cleanWords(words.slice(l.first, l.first + l.count)).map((w) => w.text).join(" ") })).filter((l) => l.text) : [];
  const locked = edit.status === "rendering" || edit.status === "preparing";
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const call = async (method: "PATCH" | "DELETE", body?: unknown) => {
    const res = await fetch(`/api/edits/${edit.id}/transcript`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const out = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(out.error ?? "Could not save. Try again.");
    onChanged();
  };

  const save = async (l: TranscriptLine) => {
    if (text.trim() === l.text) return setEditing(null);
    setSaving(true);
    try {
      await call("PATCH", { first: l.first, count: l.count, text });
      toast.success("Line saved. The captions follow it.");
      setEditing(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{spoken ? `Transcript · English, translated from ${languageName(spoken)}` : "Transcript"}</CardTitle>
        {corrected && (
          <CardAction>
            <Button size="sm" variant="ghost" disabled={locked || saving} onClick={() => setConfirmReset(true)}>
              <RotateCcw /> Back to what the doctor said
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {lines.length ? (
          <div className="max-h-96 overflow-y-auto rounded-sm border">
            <table className="w-full text-13">
              <tbody>
                {lines.map((l, i) => (
                  <tr key={`${l.first}-${l.from}`} className="group border-b last:border-b-0">
                    <td className="w-28 px-3 py-2 align-top font-mono text-xs tabular-nums">
                      {formatTime(l.from)}–{formatTime(l.to)}
                    </td>
                    {editing === i ? (
                      <td className="px-3 py-2" colSpan={2}>
                        <Textarea
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          rows={2}
                          autoFocus
                          aria-label={`Line at ${formatTime(l.from)}`}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void save(l);
                            }
                            if (e.key === "Escape") setEditing(null);
                          }}
                        />
                        <div className="mt-2 flex items-center gap-2">
                          <Button size="sm" disabled={saving} onClick={() => void save(l)}>
                            {saving && <Loader2 className="animate-spin" />} Save
                          </Button>
                          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(null)}>
                            Cancel
                          </Button>
                          <span className="text-xs text-muted-foreground">Only the words change; they stay in time with the voice.</span>
                        </div>
                      </td>
                    ) : (
                      <>
                        {/* A double-click on the line edits it (2026-12-22), as the pencil does. */}
                        <td
                          className={locked || saving || editing !== null ? "px-3 py-2" : "cursor-text px-3 py-2 hover:bg-muted/50"}
                          title={locked ? undefined : "Double-click to edit"}
                          onDoubleClick={() => {
                            if (locked || saving || editing !== null) return;
                            window.getSelection()?.removeAllRanges();
                            setEditing(i);
                            setText(l.text);
                          }}
                        >
                          {l.text}
                        </td>
                        <td className="w-10 px-1 py-1 text-right align-top">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit the line at ${formatTime(l.from)}`}
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            disabled={locked || saving || editing !== null}
                            onClick={() => (setEditing(i), setText(l.text))}
                          >
                            <Pencil />
                          </Button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No transcript yet. It appears here once the recording has been prepared.</p>
        )}
        <ConfirmDialog
          open={confirmReset}
          title="Undo the corrections?"
          description="The captions go back to the words as transcribed from the recording."
          confirmLabel="Undo corrections"
          onClose={() => setConfirmReset(false)}
          onConfirm={async () => {
            try {
              await call("DELETE");
              toast.success("The captions are back to what the doctor said.");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        />
      </CardContent>
    </Card>
  );
}
