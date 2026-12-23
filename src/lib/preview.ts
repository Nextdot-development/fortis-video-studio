import path from "node:path";
import { stat } from "node:fs/promises";
import { getEdit } from "@/lib/edits";
import { dir } from "@/lib/storage";
import type { Timeline } from "@/lib/render/timeline";

/**
 * Previews while editing (the user, 2026-12-22): a few seconds of the film round the moment being worked on, made as
 * the film is made (render/index.ts renderEdit with a window), so it looks as the finished video will. One at a time
 * for an edit; asked for again while one is being made, only the latest is made next.
 */

export type PreviewAt = { raw?: number; film?: number };
/** `moment`: the film second the editor shows as a still. */
export type Preview = { url: string; start: number; end: number; moment: number };

type Slot = { busy: boolean; next: { at: PreviewAt; waiting: { ok: (p: Preview) => void; fail: (e: Error) => void }[] } | null; idle: (() => void)[] };
const slots = ((globalThis as { __previews?: Map<string, Slot> }).__previews ??= new Map());
const slot = (id: string) => {
  let s = slots.get(id);
  if (!s) slots.set(id, (s = { busy: false, next: null, idle: [] }));
  return s;
};

export const previewFile = async (id: string) => path.join(await dir("tmp"), "previews", `${id}.mp4`);

/** The preview of this moment, or of a later one asked for meanwhile (only the latest is made). */
export function makePreview(id: string, at: PreviewAt): Promise<Preview> {
  const s = slot(id);
  return new Promise((ok, fail) => {
    s.next = { at, waiting: [...(s.next?.waiting ?? []), { ok, fail }] };
    void pump(id);
  });
}

async function pump(id: string) {
  const s = slot(id);
  if (s.busy || !s.next) return;
  const job = s.next;
  s.next = null;
  s.busy = true;
  try {
    const edit = await getEdit(id);
    if (!edit) throw new Error("Edit not found.");
    if (edit.status === "rendering" || edit.status === "preparing") throw new Error("The edit is being prepared or rendered. The preview comes back when it is done.");
    const { renderEdit, previewWindow } = await import("@/lib/render");
    const file = await renderEdit(id, undefined, job.at);
    const t = (await getEdit(id))?.timeline as Timeline;
    const { start, end, moment } = previewWindow(t, job.at);
    const version = Math.round((await stat(file)).mtimeMs);
    for (const w of job.waiting) w.ok({ url: `/api/edits/${id}/preview?v=${version}`, start, end, moment });
  } catch (err) {
    for (const w of job.waiting) w.fail(err as Error);
  } finally {
    s.busy = false;
    if (s.next) void pump(id);
    else for (const f of s.idle.splice(0)) f();
  }
}

/** Waits until no preview of this edit is being made (a render uses the same saved pieces of the film). */
export function previewIdle(id: string): Promise<void> {
  const s = slot(id);
  if (!s.busy && !s.next) return Promise.resolve();
  return new Promise((ok) => s.idle.push(ok));
}
