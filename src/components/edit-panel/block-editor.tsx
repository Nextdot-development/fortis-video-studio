"use client";

import { useState } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { TextPreview } from "@/components/edit-panel/text-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { clock, parseClock } from "@/lib/client/time";
import type { Block } from "@/lib/plan/types";

/** Text size choices for one panel, as a share of the house size. */
const TEXT_SIZES = [70, 80, 90, 100, 110, 120, 130, 140, 150];

type Props = {
  block: Block;
  script: boolean;
  long: boolean;
  onChange: (b: Block) => void;
  onRemove: () => void;
  /** Address of a picture of this panel as drawn in the film; null when there is nothing to preview. */
  previewSrc?: (b: Block) => string | null;
};

export function TimeField({ value, onChange, label, placeholder }: { value: number | null; onChange: (v: number | null) => void; label: string; placeholder: string }) {
  const [text, setText] = useState(value === null ? "" : clock(value, value % 1 !== 0));
  const bad = text.trim() !== "" && parseClock(text) === null;
  return (
    <Input
      value={text}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={bad}
      className="w-24 font-mono text-13 tabular-nums"
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : parseClock(e.target.value);
        if (e.target.value.trim() === "" || v !== null) onChange(v);
      }}
    />
  );
}

/** One planning block: when it shows, what it says, and which slides cover it. */
export function BlockEditor({ block, script, long, onChange, onRemove, previewSrc }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [preview, setPreview] = useState(false);
  const src = preview && previewSrc ? previewSrc(block) : null;
  const set = (p: Partial<Block>) => onChange({ ...block, ...p });
  return (
    <div className="flex flex-col gap-3 rounded-sm border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <TimeField value={block.from} label="Starts at" placeholder="0:00" onChange={(v) => set({ from: v ?? 0 })} />
        <span className="text-muted-foreground">–</span>
        <TimeField value={block.to} label="Ends at" placeholder="to pause" onChange={(v) => set({ to: v })} />
        {block.intro && <Badge>Name plate</Badge>}
        <Input
          value={block.slides.map((s) => s.number).join(", ")}
          placeholder="Slides, e.g. 1, 2"
          aria-label="B-roll slides"
          className="w-40"
          onChange={(e) => {
            const numbers = [...new Set(e.target.value.split(/[^\d]+/).filter(Boolean).map(Number))];
            set({ slides: numbers.map((n) => block.slides.find((s) => s.number === n) ?? { number: n, from: null, to: null, label: null, popup: false }) });
          }}
        />
        <Select
          value={String(Math.round((block.size ?? 1) * 100))}
          onValueChange={(v) => {
            set({ size: Number(v) / 100 === 1 ? undefined : Number(v) / 100 });
            // Changing the size shows how it looks.
            setPreview(true);
          }}
        >
          <SelectTrigger className="w-[132px]" aria-label="Text size">
            <SelectValue>Size {Math.round((block.size ?? 1) * 100)}%</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TEXT_SIZES.map((v) => (
              <SelectItem key={v} value={String(v)}>
                {v}%{v === 100 ? " (house size)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {previewSrc && (
          <Button variant="ghost" size="sm" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
            {preview ? <EyeOff /> : <Eye />} Preview
          </Button>
        )}
        <Button variant="ghost" size="icon" className="ml-auto" onClick={() => (block.text.trim() ? setConfirm(true) : onRemove())} aria-label="Remove this panel">
          <Trash2 />
        </Button>
      </div>
      {script ? (
        <Textarea value={block.text} rows={3} placeholder="Spoken text shown as subtitles" aria-label="Subtitle text" onChange={(e) => set({ text: e.target.value })} />
      ) : (
        <Input value={block.text} placeholder="On-screen text" aria-label="On-screen text" onChange={(e) => set({ text: e.target.value })} />
      )}
      <Input
        value={block.keywords.join(", ")}
        placeholder={script ? "Words shown in green (bold in the planning document), separated by commas" : "Words shown in yellow (bold in the planning document), separated by commas"}
        aria-label={script ? "Green words" : "Yellow words"}
        onChange={(e) => set({ keywords: e.target.value.split(",").map((k) => k.trim()).filter(Boolean) })}
      />
      {src && <TextPreview src={src} vertical={!long} />}
      <ConfirmDialog
        open={confirm}
        title="Remove this panel?"
        description={`“${block.text.slice(0, 60)}” is taken out of the film. “Undo my changes” brings it back until you leave the page.`}
        confirmLabel="Remove panel"
        onClose={() => setConfirm(false)}
        onConfirm={onRemove}
      />
    </div>
  );
}
