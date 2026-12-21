"use client";

import { useState } from "react";
import { ImagePlus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrollAdd } from "@/components/edit-panel/broll-add";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { FullEdit } from "@/hooks/use-edit";
import { clock } from "@/lib/client/time";
import { TITLE_SLIDE_BASE, withTitles } from "@/lib/plan/centre";
import type { Block } from "@/lib/plan/types";
import type { FileRef } from "@/lib/prepare";

type Props = { edit: FullEdit; send: (url: string, method: string, body?: unknown) => Promise<true | string> };

/**
 * Long videos (On-screen text tab): the picture in each title card's frame ("Centre OST"), kept apart from the b-roll.
 * Optional: without one the card shows the title alone on the mint background. Its slide is the row's own, else a fixed
 * one from TITLE_SLIDE_BASE (plan/centre.ts).
 */
export function TitleCardPictures({ edit, send }: Props) {
  const plan = edit.plan ? withTitles(edit.plan) : null;
  const cards = (plan?.blocks ?? []).filter((b) => b.titleCard);
  if (!plan || !cards.length) return null;

  const add = async (slide: number, ref: FileRef): Promise<boolean> => {
    const result = await send(`/api/edits/${edit.id}/brolls`, "POST", { slide, file: ref, at: null });
    if (result === true) toast.success("Added the title card's picture.");
    else toast.error(result);
    return result === true;
  };
  const remove = async (slide: number) => {
    const result = await send(`/api/edits/${edit.id}/brolls/${slide}`, "DELETE");
    if (result === true) toast.success("Removed the title card's picture: the title shows alone.");
    else toast.error(result);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Title card pictures</CardTitle>
        <CardDescription>The picture in the frame beside each title (Centre OST). Optional: without one, the title shows alone.</CardDescription>
      </CardHeader>
      <CardContent>
      <ul className="flex flex-col gap-3">
        {cards.map((b) => (
          <TitleCardRow key={b.slides[0].number} edit={edit} block={b} onAdd={(ref) => add(b.slides[0].number, ref)} onRemove={remove} />
        ))}
      </ul>
      </CardContent>
    </Card>
  );
}

function TitleCardRow({ edit, block, onAdd, onRemove }: { edit: FullEdit; block: Block; onAdd: (ref: FileRef) => Promise<boolean>; onRemove: (slide: number) => Promise<void> }) {
  const slide = block.slides[0]?.number ?? null;
  const broll = slide === null ? null : (edit.brolls.find((x) => x.slide === slide && x.path) ?? null);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const locked = edit.status === "rendering" || edit.status === "preparing";
  return (
    <li className="flex flex-col gap-3 rounded-sm border px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* The frame's shape (780 × 727) with the picture filling it, as in the film. */}
        <div className="flex aspect-[780/727] w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border-2 border-black bg-[#E9FCF2]">
          {broll ? (
            broll.kind === "video" ? (
              <video src={`/api/brolls/${broll.id}/media`} muted playsInline className="size-full object-cover" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/brolls/${broll.id}/media`} alt="" className="size-full object-cover" />
            )
          ) : (
            <span className="px-1 text-center text-xs text-muted-foreground">No picture</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            {clock(block.from)}
            {block.to !== null && ` – ${clock(block.to)}`}
            {slide !== null && slide < TITLE_SLIDE_BASE && ` · Slide ${slide}`}
          </p>
          <p className="text-sm font-medium">{block.titleCard}</p>
        </div>
        <div className="flex items-center gap-2">
          {broll ? (
            <>
              <Button size="sm" variant="outline" disabled={locked} onClick={() => setAdding((v) => !v)}>
                <RefreshCw /> Replace
              </Button>
              <Button size="icon-sm" variant="ghost" disabled={locked} onClick={() => setConfirm(true)} aria-label="Remove the title card's picture">
                <Trash2 />
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={locked} onClick={() => setAdding((v) => !v)}>
              <ImagePlus /> Add picture
            </Button>
          )}
        </div>
      </div>
      {adding && (
        <BrollAdd
          onReady={async (ref) => {
            const ok = await onAdd(ref);
            if (ok) setAdding(false);
            return ok;
          }}
          onCancel={() => setAdding(false)}
        />
      )}
      <ConfirmDialog
        open={confirm}
        title="Remove the picture?"
        description="The title card will show the title alone on the mint background."
        confirmLabel="Remove"
        onConfirm={() => onRemove(slide!)}
        onClose={() => setConfirm(false)}
      />
    </li>
  );
}
