"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { AutosaveBar } from "@/components/autosave-bar";
import { BlockEditor } from "@/components/edit-panel/block-editor";
import { NamePlateEditor } from "@/components/edit-panel/name-plate-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { hasShortText } from "@/lib/edit-kinds";
import type { Edit } from "@/lib/edits";
import type { Block, Plan } from "@/lib/plan/types";
import { withCentreTitles } from "@/lib/plan/centre";

type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

const EMPTY_PLAN: Plan = {
  title: null, topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: null,
  start: null, end: null, cuts: [], blocks: [], mode: "table", links: [], problems: [], warnings: [],
};

const newBlock = (from: number): Block => ({ from, to: from + 2, text: "", keywords: [], bullets: [], slides: [], titleCard: null, intro: false });

/** Saved in time order; the list on screen keeps the order you work in. */
const inOrder = (blocks: Block[]) => [...blocks].sort((a, b) => a.from - b.from);

export function TextTab({ edit, save }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <PanelsCard edit={edit} save={save} />
      <SpeakerSection edit={edit} save={save} />
    </div>
  );
}

function PanelsCard({ edit, save }: Props) {
  // Older plans: "Centre OST:" read as text is the title card it labels.
  const plan = withCentreTitles(edit.plan ?? EMPTY_PLAN);
  const [opened] = useState(() => ({ blocks: plan.blocks, topic: plan.topic ?? "" }));
  const [blocks, setBlocks] = useState<Block[]>(plan.blocks);
  const [topic, setTopic] = useState(plan.topic ?? "");
  const [keys, setKeys] = useState(() => plan.blocks.map((_, i) => i));
  const [nextKey, setNextKey] = useState(plan.blocks.length);
  const script = plan.mode === "script";

  const auto = useAutosave({
    value: { topic: topic.trim(), blocks: inOrder(blocks) },
    saved: { topic: plan.topic ?? "", blocks: plan.blocks },
    save: async (v) => {
      const bad = v.blocks.find((b) => b.to !== null && b.to <= b.from);
      if (bad) return `“${bad.text.slice(0, 30) || "A panel"}” ends before it starts. Fix its times to save.`;
      return save({ plan: { ...plan, topic: v.topic || null, blocks: v.blocks } });
    },
  });

  // Normal Shorts: a white and a yellow line, or all white with the bold words yellow.
  const normalShort = edit.format === "short" && hasShortText(edit.kind);
  const [colours, setColours] = useState<"lines" | "keywords">((edit.settings as { textColours?: string } | null)?.textColours === "keywords" ? "keywords" : "lines");
  const pickColours = async (v: "lines" | "keywords") => {
    const before = colours;
    setColours(v);
    if ((await save({ settings: { textColours: v } } as Partial<Edit>)) !== true) setColours(before);
  };

  // A frame from the middle of the panel's time, with its text drawn as in the film.
  const previewSrc = (b: Block) =>
    `/api/edits/${edit.id}/text-preview?${new URLSearchParams({
      colours,
      text: b.titleCard ?? b.text,
      size: String(b.size ?? 1),
      keywords: b.keywords.join("|"),
      t: String(b.to !== null ? (b.from + b.to) / 2 : b.from + 1),
    })}`;
  const update = (i: number, b: Block) => setBlocks((list) => list.map((x, j) => (j === i ? b : x)));
  const remove = (i: number) => {
    setBlocks((list) => list.filter((_, j) => j !== i));
    setKeys((k) => k.filter((_, j) => j !== i));
  };
  const add = () => {
    const last = blocks.reduce((m, b) => Math.max(m, b.to ?? b.from), 0);
    setBlocks((list) => [...list, newBlock(Math.round(last) + 1)]);
    setKeys((k) => [...k, nextKey]);
    setNextKey((n) => n + 1);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>On-screen text</CardTitle>
        <CardDescription>Times are in the raw recording.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <Field label="Topic" htmlFor="topic" className="max-w-md">
            <Input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Heart Health" />
          </Field>
          {normalShort && (
            <Field label="Text colours" htmlFor="text-colours" className="max-w-md" hint={colours === "keywords" ? "The bold words (Keywords on each panel) in yellow, the rest white." : "As the samples: a one-line text is white with its bold words in yellow."}>
              <Select value={colours} onValueChange={(v) => void pickColours(v as "lines" | "keywords")}>
                <SelectTrigger id="text-colours">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="lines">First line white, second line yellow</SelectItem>
                  <SelectItem value="keywords">All white, bold words in yellow</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          {blocks.map((b, i) => (
            <BlockEditor
              key={keys[i]}
              block={b}
              script={script}
              long={edit.format === "long"}
              onChange={(nb) => update(i, nb)}
              onRemove={() => remove(i)}
              previewSrc={edit.recording?.path ? previewSrc : undefined}
            />
          ))}
          <Button variant="outline" size="sm" className="self-start" onClick={add}>
            <Plus /> Add panel
          </Button>
        </div>
        <AutosaveBar
          state={auto}
          rendered={edit.status === "done"}
          resetLabel="Undo my changes"
          onReset={() => {
            setBlocks(opened.blocks);
            setTopic(opened.topic);
            setKeys(opened.blocks.map((_, i) => nextKey + i));
            setNextKey((n) => n + opened.blocks.length);
          }}
        />
      </CardContent>
    </Card>
  );
}

function SpeakerSection({ edit, save }: Props) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Name plate</CardTitle>
      </CardHeader>
      <CardContent>
        <NamePlateEditor edit={edit} save={save} />
      </CardContent>
    </Card>
  );
}
