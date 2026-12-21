"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { BrollAdd } from "@/components/edit-panel/broll-add";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { FullEdit } from "@/hooks/use-edit";
import { clock } from "@/lib/client/time";
import type { FileRef } from "@/lib/prepare";

type Item = { key: number; name: string; duration: number | null } & ({ part: number } | { file: FileRef });
let nextKey = 1;

/** The recording's parts as they are now (one, the whole recording, for one joined before parts were kept). */
function itemsOf(edit: FullEdit): Item[] {
  const rec = edit.recording;
  if (!rec) return [];
  const parts = rec.parts?.length ? rec.parts : [{ name: rec.original_name, duration: rec.duration ?? 0 }];
  return parts.map((p, i) => ({ key: nextKey++, part: i, name: p.name, duration: p.duration }));
}

/**
 * The files the recording is made of, in order: removed, added (upload or Drive link) or put in another order, then
 * joined again (the edit is prepared again: transcript, cuts, timeline).
 */
export function RecordingParts({ edit, onChanged, editing, onDone }: { edit: FullEdit; onChanged: () => void; editing: boolean; onDone: () => void }) {
  const [items, setItems] = useState<Item[]>(() => itemsOf(edit));
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const original = itemsOf(edit);
  // Joined before parts were kept: its files can be found again by where the picture jumps between them.
  const joined = edit.recording && !edit.recording.parts?.length ? edit.recording.original_name.split(" + ").filter(Boolean) : [];
  const [splitting, setSplitting] = useState(false);
  const split = async () => {
    setSplitting(true);
    const res = await fetch(`/api/edits/${edit.id}/recording/split`, { method: "POST" }).catch(() => null);
    setSplitting(false);
    const body = (await res?.json().catch(() => ({}))) as { error?: string };
    if (!res?.ok) return toast.error(body?.error ?? "Could not split the recording. Try again.");
    toast.success(`Finding the ${joined.length} files in the recording. They can be rearranged when it is done.`);
    onChanged();
  };
  const splitOffer =
    joined.length > 1 ? (
      <div className="flex flex-wrap items-center gap-2 rounded-sm border border-dashed px-3 py-2 text-13">
        <span className="min-w-0 flex-1 text-muted-foreground">
          These {joined.length} files were joined into one before they were kept apart. Split them to rearrange or remove one.
        </span>
        <Button size="sm" variant="outline" disabled={splitting || edit.status === "preparing" || edit.status === "rendering"} onClick={() => void split()}>
          {splitting && <Loader2 className="animate-spin" />} Split into its {joined.length} files
        </Button>
      </div>
    ) : null;
  const changed = items.length !== original.length || items.some((it, i) => !("part" in it) || it.part !== i);

  const move = (i: number, by: number) =>
    setItems((xs) => {
      const j = i + by;
      if (j < 0 || j >= xs.length) return xs;
      const out = [...xs];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });

  const apply = async () => {
    setBusy(true);
    const res = await fetch(`/api/edits/${edit.id}/recording`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ parts: items.map((it) => ("part" in it ? { part: it.part } : { file: it.file })) }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => ({}))) as { error?: string };
    if (!res?.ok) return toast.error(body?.error ?? "Could not change the recording. Try again.");
    toast.success("Joining the recording again. The edit is prepared again when it is done.");
    onDone();
    onChanged();
  };

  if (!editing)
    return splitOffer ? (
      <div className="mt-3">{splitOffer}</div>
    ) : original.length > 1 ? (
      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-13 text-muted-foreground">
        {original.map((it) => (
          <li key={it.key}>
            <span className="text-foreground">{it.name}</span> · {clock(it.duration ?? 0, false)}
          </li>
        ))}
      </ol>
    ) : null;

  return (
    <div className="mt-3 flex flex-col gap-3">
      {splitOffer}
      <ol className="flex flex-col gap-1.5">
        {items.map((it, i) => (
          <li key={it.key} className="flex items-center gap-2 rounded-sm border px-2 py-1.5 text-13">
            <span className="w-5 text-right text-muted-foreground tabular-nums">{i + 1}.</span>
            <span className="min-w-0 flex-1 truncate" title={it.name}>
              {it.name}
              {"file" in it && <span className="text-muted-foreground"> · new</span>}
            </span>
            {it.duration ? <span className="text-muted-foreground tabular-nums">{clock(it.duration, false)}</span> : null}
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${it.name} up`} disabled={i === 0 || busy} onClick={() => move(i, -1)}>
              <ArrowUp />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${it.name} down`} disabled={i === items.length - 1 || busy} onClick={() => move(i, 1)}>
              <ArrowDown />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={`Remove ${it.name}`} disabled={items.length === 1 || busy} onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}>
              <X />
            </Button>
          </li>
        ))}
      </ol>
      {adding ? (
        <BrollAdd
          recording
          onCancel={() => setAdding(false)}
          onReady={async (file) => {
            setItems((xs) => [...xs, { key: nextKey++, file, name: "name" in file ? file.name : "Google Drive file", duration: null }]);
            setAdding(false);
            return true;
          }}
        />
      ) : (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAdding(true)} disabled={busy}>
          <Plus /> Add a part
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!changed || busy || adding} onClick={() => setConfirm(true)}>
          {busy && <Loader2 className="animate-spin" />} Apply
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => (setItems(original), onDone())}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground">Joined in this order.</span>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Change the recording?"
        description="The parts are joined again in this order and the edit is prepared again (transcript, cuts, timing). Cuts, the name plate's times and answer times you set by hand are cleared; check the b-roll times after."
        confirmLabel="Change the recording"
        onClose={() => setConfirm(false)}
        onConfirm={apply}
      />
    </div>
  );
}
