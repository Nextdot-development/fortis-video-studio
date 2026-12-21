"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, ImagePlus, Loader2, Mic, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AutosaveBar } from "@/components/autosave-bar";
import { TimeField } from "@/components/edit-panel/block-editor";
import { SubtitlesCard } from "@/components/edit-panel/subtitles-card";
import { TranscriptCard } from "@/components/edit-panel/transcript-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useInstantToggle } from "@/hooks/use-instant-toggle";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { clock } from "@/lib/client/time";
import type { Edit } from "@/lib/edits";
import { mythsFromPlan, type MythCard, type MythQuestion } from "@/lib/render/myth";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Timeline } from "@/lib/render/timeline";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string>; onChanged: () => void };
type Row = { key: number; text: string; answer: { from: number | null; to: number | null } | null };

let nextKey = 1;
const rowsOf = (qs: MythQuestion[]): Row[] => qs.map((q) => ({ key: nextKey++, text: q.text, answer: q.answer ? { from: q.answer.from, to: q.answer.to } : null }));
const questionsOf = (rows: Row[]): MythQuestion[] =>
  rows
    .filter((r) => r.text.trim())
    .map((r) => ({ text: r.text.trim(), answer: r.answer && r.answer.from !== null && r.answer.to !== null ? { from: r.answer.from, to: r.answer.to } : null }));

/** Myth vs Fact: the myths on the question cards, where each answer is in the recording, the question voice and the photo. */
export function QuestionsTab({ edit, save, onChanged }: Props) {
  const duration = edit.recording?.duration ?? 0;
  // Answer times from the planning sheet may run "to the end": shown and kept within the recording.
  const within = (a: MythQuestion["answer"]) => (a && duration > 0 ? { from: Math.min(a.from, duration), to: Math.min(a.to, duration) } : (a ?? null));
  const stored = ((edit.settings as { myth?: { questions?: MythQuestion[] } }).myth?.questions ?? []).map((q) => ({ text: q.text, answer: within(q.answer) }));
  const [rows, setRows] = useState<Row[]>(() => rowsOf(stored));
  const [confirmPlan, setConfirmPlan] = useState(false);
  const planned = mythsFromPlan(edit.plan, edit.recording?.transcript);
  const timeline = edit.timeline as Timeline | null;
  // What the film uses now, per question (by position among the questions that have text).
  const cards = new Map(
    (timeline?.myth?.cards ?? []).flatMap((c) => (c.kind === "question" ? [[c.index, c] as const] : [])) as [number, Extract<MythCard, { kind: "question" }>][],
  );
  const questions = questionsOf(rows);
  const problem = questions.some((q, i) => {
    const r = rows.filter((x) => x.text.trim())[i]?.answer;
    return r && (r.from === null) !== (r.to === null);
  })
    ? "Enter both answer times, or neither."
    : questions.some((q) => q.answer && (q.answer.to <= q.answer.from + 0.5 || q.answer.to > duration + 0.01))
      ? `Each answer must end after it starts, within the recording (0:00 – ${clock(duration)}).`
      : null;
  const auto = useAutosave({
    value: questions,
    saved: stored,
    save: (v) => (problem ? Promise.resolve(problem) : save({ settings: { myth: { questions: v } } })),
  });

  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  let shown = -1;
  return (
    <div className="flex flex-col gap-6">
      <SubtitlesCard edit={edit} save={save} />
      <Card>
        <CardHeader>
          <CardTitle>Myths</CardTitle>
          <CardAction className="flex gap-2">
            {planned.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmPlan(true)}>
                <FileText /> Use the planning sheet
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, { key: nextKey++, text: "", answer: null }])}>
              <Plus /> Add myth
            </Button>
          </CardAction>
        </CardHeader>
        <ConfirmDialog
          open={confirmPlan}
          title="Use the myths in the planning sheet?"
          description={`The ${planned.length} myths in the planning sheet replace these, each with its answer where the sheet puts it.`}
          confirmLabel="Use the planning sheet"
          onClose={() => setConfirmPlan(false)}
          onConfirm={() => setRows(rowsOf(planned.map((q) => ({ text: q.text, answer: within(q.answer) }))))}
        />
        <CardContent className="flex flex-col gap-5">
          <p className="text-13 text-muted-foreground">
            Each myth gets a question card, then the doctor&apos;s answer. Answers are found in the recording where the doctor reads the myth; when one
            is wrong or not found, enter its start and end (raw recording times).
          </p>
          {rows.map((r, i) => {
            if (r.text.trim()) shown++;
            const card = r.text.trim() ? cards.get(shown) : undefined;
            const found = card?.answer;
            return (
              <div key={r.key} className="flex flex-col gap-2 border-t pt-4 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-13 tabular-nums text-muted-foreground">{i + 1}.</span>
                  <Input value={r.text} aria-label={`Myth ${i + 1}`} onChange={(e) => set(r.key, { text: e.target.value })} placeholder="Is infertility caused only by hormonal imbalances?" />
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove myth ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-8">
                  <span className="text-13 text-muted-foreground">Answer</span>
                  <TimeField
                    value={r.answer?.from ?? null}
                    label={`Answer ${i + 1} starts at`}
                    placeholder={found ? clock(found.from, true) : "0:00.0"}
                    onChange={(v) => set(r.key, { answer: v === null && r.answer?.to == null ? null : { from: v, to: r.answer?.to ?? null } })}
                  />
                  <span className="text-muted-foreground">–</span>
                  <TimeField
                    value={r.answer?.to ?? null}
                    label={`Answer ${i + 1} ends at`}
                    placeholder={found ? clock(found.to, true) : "0:00.0"}
                    onChange={(v) => set(r.key, { answer: v === null && r.answer?.from == null ? null : { from: r.answer?.from ?? null, to: v } })}
                  />
                  {r.text.trim() &&
                    (card?.byHand ? (
                      <Badge tone="info">Set by hand</Badge>
                    ) : found ? (
                      <Badge tone="ok">Found in the recording</Badge>
                    ) : (
                      <Badge tone="bad">Not found: enter its times</Badge>
                    ))}
                </div>
              </div>
            );
          })}
          {!rows.length && <p className="text-13 text-muted-foreground">No myths yet. Add one for each question card.</p>}
        </CardContent>
      </Card>
      {(edit.settings as { subtitles?: boolean }).subtitles !== false && <TranscriptCard edit={edit} onChanged={onChanged} />}
      <MythFilesCard edit={edit} save={save} onChanged={onChanged} />
      <AutosaveBar state={auto} rendered={edit.status === "done"} resetLabel="Undo my changes" onReset={() => setRows(rowsOf(stored))} />
    </div>
  );
}

/** The question voice and the doctor's photo: each played or shown, replaced or removed. */
function MythFilesCard({ edit, save, onChanged }: Props) {
  const [clip, setClip] = useInstantToggle((edit.settings as { introClip?: boolean }).introClip !== false, useCallback((v: boolean) => save({ settings: { introClip: v } }), [save]));
  const myth = (edit.settings as { myth?: { voice?: string | null; photo?: string | null } }).myth;
  const v = encodeURIComponent(edit.updated_at);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Question voice and intro</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <MythFileRow
          edit={edit}
          which="voice"
          has={!!myth?.voice}
          accept="audio/*,.mp3,.wav,.m4a,.mpeg"
          title="Question voice"
          empty="No voice: the question cards play with music only. Add one recording of every myth read aloud, in order, with a pause between each."
          onChanged={onChanged}
        >
          <audio controls preload="none" src={`/api/edits/${edit.id}/myth?file=voice&v=${v}`} className="w-full max-w-md" />
        </MythFileRow>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="myth-clip">Doctor talking in the intro circle</Label>
            <p className="text-13 text-muted-foreground">{clip ? "A short silent clip from the recording." : "Off: the photo below is used."}</p>
          </div>
          <Switch id="myth-clip" checked={clip} onCheckedChange={setClip} disabled={edit.status === "rendering"} />
        </div>
        {!clip && (
          <MythFileRow
            edit={edit}
            which="photo"
            has={!!myth?.photo}
            accept="image/jpeg,image/png,image/webp"
            title="Doctor's photo"
            empty="No photo: the intro card uses a frame of the recording. A portrait photo with the face in the upper middle looks best."
            onChanged={onChanged}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file from the edit */}
            <img src={`/api/edits/${edit.id}/myth?file=photo&v=${v}`} alt="The doctor's photo for the intro card" className="size-24 rounded-full border object-cover object-top" />
          </MythFileRow>
        )}
      </CardContent>
    </Card>
  );
}

function MythFileRow(props: {
  edit: FullEdit;
  which: "voice" | "photo";
  has: boolean;
  accept: string;
  title: string;
  empty: string;
  onChanged: () => void;
  children: React.ReactNode;
}) {
  const { edit, which, has, onChanged } = props;
  const uploads = useFileUploads("file");
  const input = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const item = uploads.items[0];
  const locked = edit.status === "rendering" || edit.status === "preparing";

  async function post(file: { upload: string; name: string } | null) {
    setSaving(true);
    const res = await fetch(`/api/edits/${edit.id}/myth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ which, file }) }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    setSaving(false);
    if (res?.ok) {
      toast.success(file ? `${props.title} ${has ? "replaced" : "added"}.` : `${props.title} removed.`);
      onChanged();
    } else toast.error(body.error ?? `The ${props.title.toLowerCase()} could not be saved. Try again.`);
  }

  // As soon as the file is uploaded, it is used.
  useEffect(() => {
    const result = item?.result;
    if (!result) return;
    uploads.remove(item.key);
    void (async () => {
      await Promise.resolve(); // state changes after the effect, not inside it
      await post({ upload: result.upload, name: result.name });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per finished upload
  }, [item?.result]);

  const busy = saving || (!!item && !item.result && !item.error);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-13 font-medium">{props.title}</span>
        <div className="ml-auto flex gap-2">
          <input ref={input} type="file" accept={props.accept} hidden onChange={(e) => e.target.files?.[0] && uploads.add([e.target.files[0]], true)} />
          <Button type="button" variant="outline" size="sm" disabled={locked || busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : which === "voice" ? <Mic /> : <ImagePlus />} {has ? "Replace" : "Add"}
          </Button>
          {has && (
            <Button type="button" variant="ghost" size="sm" disabled={locked || busy} onClick={() => void post(null)}>
              <Trash2 /> Remove
            </Button>
          )}
        </div>
      </div>
      {has ? props.children : <p className="text-13 text-muted-foreground">{props.empty}</p>}
      {item?.error && <p className="text-13 text-destructive-hover">{item.error}</p>}
    </div>
  );
}
