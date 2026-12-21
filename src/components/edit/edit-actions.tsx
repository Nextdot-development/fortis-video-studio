"use client";

import { useState } from "react";
import { Download, Loader2, Play, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { FullEdit } from "@/hooks/use-edit";

type Props = { edit: FullEdit; onChanged: () => void; onDeleted: () => void };

/** Approve and render / download, render again, and delete (with confirmation). */
export function EditActions({ edit, onChanged, onDeleted }: Props) {
  const [starting, setStarting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const rendering = edit.status === "rendering";
  const done = edit.status === "done" && !!edit.film_path;
  const canRender = !!edit.recording?.path && !!edit.hospital && !rendering && edit.status !== "preparing";

  async function render() {
    setStarting(true);
    const res = await fetch(`/api/edits/${edit.id}/render`, { method: "POST" });
    setStarting(false);
    if (!res.ok) toast.error((await res.json()).error ?? "Rendering could not start. Try again.");
    onChanged();
  }

  return (
    <>
      {done ? (
        <>
          <Button asChild>
            <a href={`/api/edits/${edit.id}/film`} onClick={() => setTimeout(onChanged, 3000)}>
              <Download /> Download film
            </a>
          </Button>
          <Button variant="outline" onClick={render} disabled={!canRender || starting}>
            {starting ? <Loader2 className="animate-spin" /> : <RotateCcw />} Render again
          </Button>
        </>
      ) : (
        <Button onClick={render} disabled={!canRender || starting}>
          {starting || rendering ? <Loader2 className="animate-spin" /> : <Play />} {rendering ? "Rendering…" : "Approve and render"}
        </Button>
      )}
      {/* The hospital may be left for later (patient testimonial): it picks the logo and end card. */}
      {!edit.hospital && <span className="text-13 text-muted-foreground">Choose the hospital (Film tab) to render.</span>}
      <Button variant="ghost" className="ml-auto text-destructive hover:bg-[#fef2f2] hover:text-destructive-hover" onClick={() => setConfirm(true)} disabled={rendering}>
        <Trash2 /> Delete
      </Button>
      <ConfirmDialog
        open={confirm}
        title={`Delete “${edit.title}”?`}
        description="This removes the edit, its finished film and its b-roll. The raw recording is removed too unless another edit uses it. This can’t be undone."
        confirmLabel="Delete edit"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          const res = await fetch(`/api/edits/${edit.id}`, { method: "DELETE" }).catch(() => null);
          if (res?.ok) {
            toast.success(`Deleted ${edit.title}.`);
            onDeleted();
          } else toast.error(`Could not delete ${edit.title}. Try again.`);
        }}
      />
    </>
  );
}
