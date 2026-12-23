"use client";

import {
  usePagePreview,
  useShowInPreview,
} from "@/components/edit/edit-preview";
import { useState } from "react";
import { Plus } from "lucide-react";
import { AutosaveBar } from "@/components/autosave-bar";
import { BlockEditor } from "@/components/edit-panel/block-editor";
import { TextPreview } from "@/components/edit-panel/text-preview";
import { NamePlateEditor } from "@/components/edit-panel/name-plate-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { hasShortText } from "@/lib/edit-kinds";
import type { Edit } from "@/lib/edits";
import type { Block, Plan } from "@/lib/plan/types";
import { withCentreTitles } from "@/lib/plan/centre";
import { cn } from "@/lib/utils";

type Props = {
  edit: FullEdit;
  save: (patch: Partial<Edit>) => Promise<true | string>;
};

const EMPTY_PLAN: Plan = {
  title: null,
  topic: null,
  speaker: { name: null, designation: null, regNo: null, organisation: null },
  hospital: null,
  start: null,
  end: null,
  cuts: [],
  blocks: [],
  mode: "table",
  links: [],
  problems: [],
  warnings: [],
};

const newBlock = (from: number): Block => ({
  from,
  to: from + 2,
  text: "",
  keywords: [],
  bullets: [],
  slides: [],
  titleCard: null,
  intro: false,
});

/** Saved in time order; the list on screen keeps the order you work in. */
const inOrder = (blocks: Block[]) =>
  [...blocks].sort((a, b) => a.from - b.from);

export function TextTab({ edit, save }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <PanelsCard edit={edit} save={save} />
      <SpeakerSection edit={edit} save={save} />
    </div>
  );
}

function PanelsCard({ edit, save }: Props) {
  const showInPreview = useShowInPreview();
  // Older plans: "Centre OST:" read as text is the title card it labels.
  const plan = withCentreTitles(edit.plan ?? EMPTY_PLAN);
  const [opened] = useState(() => ({
    blocks: plan.blocks,
    topic: plan.topic ?? "",
  }));
  const [blocks, setBlocks] = useState<Block[]>(plan.blocks);
  const [topic, setTopic] = useState(plan.topic ?? "");
  const [keys, setKeys] = useState(() => plan.blocks.map((_, i) => i));
  const [nextKey, setNextKey] = useState(plan.blocks.length);
  const script = plan.mode === "script";
  // The panel whose picture is shown beside the list.
  const [selected, setSelected] = useState(0);
  const pick = (i: number, b: Block) => {
    setSelected(i);
    showInPreview({ raw: b.from });
  };

  const auto = useAutosave({
    value: { topic: topic.trim(), blocks: inOrder(blocks) },
    saved: { topic: plan.topic ?? "", blocks: plan.blocks },
    save: async (v) => {
      const bad = v.blocks.find((b) => b.to !== null && b.to <= b.from);
      if (bad)
        return `“${bad.text.slice(0, 30) || "A panel"}” ends before it starts. Fix its times to save.`;
      return save({
        plan: { ...plan, topic: v.topic || null, blocks: v.blocks },
      });
    },
  });

  // Normal Shorts: a white and a yellow line, or all white with the bold words yellow.
  const normalShort = edit.format === "short" && hasShortText(edit.kind);
  const [colours, setColours] = useState<"lines" | "keywords">(
    (edit.settings as { textColours?: string } | null)?.textColours ===
      "keywords"
      ? "keywords"
      : "lines",
  );
  const pickColours = async (v: "lines" | "keywords") => {
    const before = colours;
    setColours(v);
    if (
      (await save({ settings: { textColours: v } } as Partial<Edit>)) !== true
    )
      setColours(before);
  };

  // A frame from the middle of the panel's time, with its text drawn as in the film.
  const previewSrc = (b: Block) =>
    `/api/edits/${edit.id}/text-preview?${new URLSearchParams({
      colours,
      text: b.titleCard ?? b.text,
      size: String(b.size ?? 1),
      keywords: b.keywords.join("|"),
      break: String(b.breakAt ?? 0),
      t: String(b.to !== null ? (b.from + b.to) / 2 : b.from + 1),
    })}`;
  const update = (i: number, b: Block) =>
    setBlocks((list) => list.map((x, j) => (j === i ? b : x)));
  const remove = (i: number) => {
    setSelected((s) => (s > i ? s - 1 : Math.min(s, blocks.length - 2)));
    setBlocks((list) => list.filter((_, j) => j !== i));
    setKeys((k) => k.filter((_, j) => j !== i));
  };
  const add = () => {
    const last = blocks.reduce((m, b) => Math.max(m, b.to ?? b.from), 0);
    setBlocks((list) => [...list, newBlock(Math.round(last) + 1)]);
    setKeys((k) => [...k, nextKey]);
    setNextKey((n) => n + 1);
    setSelected(blocks.length);
  };
  const current = blocks[Math.min(selected, blocks.length - 1)];
  const pagePreview = usePagePreview();
  // One preview only: on the full page the film preview beside the tabs shows the panel.
  const canPreview =
    !pagePreview && !!edit.recording?.path && !!current && !current.intro;

  return (
    <Card>
      <CardHeader>
        <CardTitle>On-screen text</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Topic" htmlFor="topic">
              <Input
                id="topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Heart Health"
              />
            </Field>
            {normalShort && (
              <Field label="Text colours" htmlFor="text-colours">
                <Select
                  value={colours}
                  onValueChange={(v) =>
                    void pickColours(v as "lines" | "keywords")
                  }
                >
                  <SelectTrigger id="text-colours">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lines">
                      First line white, second line yellow
                    </SelectItem>
                    <SelectItem value="keywords">
                      All white, bold words in yellow
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>
          {/* The panels on the left; the chosen one drawn as in the film on the right, kept in view. */}
          <div
            className={cn(
              "grid gap-5",
              canPreview &&
                (edit.format === "long"
                  ? "@c2:grid-cols-[minmax(0,1fr)_480px]"
                  : "@c2:grid-cols-[minmax(0,1fr)_320px]"),
            )}
          >
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-13 text-muted-foreground">
                {blocks.length} {blocks.length === 1 ? "panel" : "panels"}
              </span>
              {blocks.map((b, i) => (
                <BlockEditor
                  key={keys[i]}
                  block={b}
                  number={i + 1}
                  script={script}
                  lineBreak={normalShort}
                  selected={i === selected}
                  onSelect={() => i !== selected && pick(i, b)}
                  onChange={(nb) => update(i, nb)}
                  onRemove={() => remove(i)}
                />
              ))}
              <Button
                variant="outline"
                size="sm"
                className="mt-1 self-start"
                onClick={add}
              >
                <Plus /> Add panel
              </Button>
            </div>
            {canPreview && (
              <div className="flex flex-col gap-1.5 @c2:sticky @c2:top-20 @c2:self-start">
                <span className="text-13 text-muted-foreground">
                  Panel {Math.min(selected, blocks.length - 1) + 1}
                </span>
                <TextPreview
                  src={previewSrc(current)}
                  vertical={edit.format !== "long"}
                />
              </div>
            )}
          </div>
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
