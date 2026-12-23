"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { clock, parseClock } from "@/lib/client/time";
import { keywordsFrom } from "@/lib/plan/keywords";
import type { Block } from "@/lib/plan/types";
import { cn } from "@/lib/utils";

/** Text size choices for one panel, as a share of the house size. */
const TEXT_SIZES = [70, 80, 90, 100, 110, 120, 130, 140, 150];

type Props = {
  block: Block;
  /** Its place in the list, shown on it. */
  number: number;
  script: boolean;
  /** Shorts' two-line text: the editor may choose where the second line starts. */
  lineBreak: boolean;
  /** The panel shown in the picture beside the list. */
  selected: boolean;
  onSelect: () => void;
  onChange: (b: Block) => void;
  onRemove: () => void;
};

export function TimeField({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  placeholder: string;
}) {
  const [text, setText] = useState(
    value === null ? "" : clock(value, value % 1 !== 0),
  );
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
        const v =
          e.target.value.trim() === "" ? null : parseClock(e.target.value);
        if (e.target.value.trim() === "" || v !== null) onChange(v);
      }}
    />
  );
}

/** One planning block: when it shows, what it says, and which slides cover it. Compact; its picture is shown beside the list. */
export function BlockEditor({
  block,
  number,
  script,
  lineBreak,
  selected,
  onSelect,
  onChange,
  onRemove,
}: Props) {
  const [confirm, setConfirm] = useState(false);
  const set = (p: Partial<Block>) => onChange({ ...block, ...p });
  return (
    <div
      className={cn(
        "flex gap-3 rounded-sm border p-3 transition-colors",
        selected
          ? "border-foreground/40 bg-muted/40"
          : "hover:border-foreground/20",
      )}
      onFocusCapture={onSelect}
      onPointerDown={onSelect}
    >
      <span
        className={cn(
          "mt-1.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs tabular-nums",
          selected
            ? "bg-foreground text-background"
            : "bg-muted text-muted-foreground",
        )}
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <TimeField
            value={block.from}
            label="Starts at"
            placeholder="0:00"
            onChange={(v) => set({ from: v ?? 0 })}
          />
          <span className="text-muted-foreground">–</span>
          <TimeField
            value={block.to}
            label="Ends at"
            placeholder="to pause"
            onChange={(v) => set({ to: v })}
          />
          {block.intro && <Badge>Name plate</Badge>}
          <label className="flex h-9 items-center gap-1.5 rounded-sm border px-2.5 text-13 text-muted-foreground focus-within:ring-2 focus-within:ring-ring/40">
            Slides
            <input
              value={block.slides.map((s) => s.number).join(", ")}
              placeholder="–"
              aria-label="B-roll slides"
              className="w-14 bg-transparent text-foreground tabular-nums outline-none placeholder:text-muted-foreground"
              onChange={(e) => {
                const numbers = [
                  ...new Set(
                    e.target.value
                      .split(/[^\d]+/)
                      .filter(Boolean)
                      .map(Number),
                  ),
                ];
                set({
                  slides: numbers.map(
                    (n) =>
                      block.slides.find((s) => s.number === n) ?? {
                        number: n,
                        from: null,
                        to: null,
                        label: null,
                        popup: false,
                      },
                  ),
                });
              }}
            />
          </label>
          <Select
            value={String(Math.round((block.size ?? 1) * 100))}
            onValueChange={(v) =>
              set({ size: Number(v) / 100 === 1 ? undefined : Number(v) / 100 })
            }
          >
            <SelectTrigger className="w-[116px]" aria-label="Text size">
              <SelectValue>
                Size {Math.round((block.size ?? 1) * 100)}%
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {TEXT_SIZES.map((v) => (
                <SelectItem key={v} value={String(v)}>
                  {v}%{v === 100 ? " (house size)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto text-muted-foreground"
            onClick={() => (block.text.trim() ? setConfirm(true) : onRemove())}
            aria-label="Remove this panel"
          >
            <Trash2 />
          </Button>
        </div>
        {script ? (
          <Textarea
            value={block.text}
            rows={3}
            placeholder="Spoken text shown as subtitles"
            aria-label="Subtitle text"
            onChange={(e) => set({ text: e.target.value })}
          />
        ) : (
          <PanelTextInput
            block={block}
            twoLines={lineBreak && !block.intro}
            onChange={(p) => set(p)}
          />
        )}
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              script ? "bg-green-500" : "bg-yellow-400",
            )}
            aria-hidden
          />
          <KeywordsInput
            block={block}
            script={script}
            onChange={(keywords) => set({ keywords })}
          />
        </div>
      </div>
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

/**
 * The coloured words, typed with or without commas. What is typed stays as typed (a comma is not swallowed); the
 * keywords are read from it with keywordsFrom. A change from outside (Undo) shows the saved words again.
 */
function KeywordsInput({
  block,
  script,
  onChange,
}: {
  block: Block;
  script: boolean;
  onChange: (k: string[]) => void;
}) {
  const joined = block.keywords.join("|");
  const [raw, setRaw] = useState(block.keywords.join(", "));
  const [last, setLast] = useState(joined);
  if (joined !== last) {
    setLast(joined);
    if (keywordsFrom(raw, block.text).join("|") !== joined)
      setRaw(block.keywords.join(", "));
  }
  return (
    <Input
      value={raw}
      placeholder={script ? "Green words" : "Yellow words"}
      aria-label={script ? "Green words" : "Yellow words"}
      className="h-8 text-13"
      onChange={(e) => {
        setRaw(e.target.value);
        const k = keywordsFrom(e.target.value, block.text);
        setLast(k.join("|"));
        onChange(k);
      }}
    />
  );
}

/**
 * The panel's text. On a Short's two lines, Enter starts the second line where the cursor is (the user, 2026-12-22:
 * the word buttons were too complex); without one the text splits in the middle. Kept as one line of text plus the
 * word the second line starts from (`breakAt`), so everything else reads the text as before.
 */
function PanelTextInput({
  block,
  twoLines,
  onChange,
}: {
  block: Block;
  twoLines: boolean;
  onChange: (p: Partial<Block>) => void;
}) {
  const shown = (b: Block) => {
    const words = b.text.trim().split(/\s+/).filter(Boolean);
    return twoLines && b.breakAt && b.breakAt > 0 && b.breakAt < words.length
      ? `${words.slice(0, b.breakAt).join(" ")}\n${words.slice(b.breakAt).join(" ")}`
      : b.text;
  };
  const key = `${block.text}|${block.breakAt ?? ""}`;
  const [raw, setRaw] = useState(() => shown(block));
  const [last, setLast] = useState(key);
  if (key !== last) {
    // Changed from outside (Undo): show it again.
    setLast(key);
    setRaw(shown(block));
  }
  if (!twoLines)
    return (
      <Input
        value={block.text}
        placeholder="On-screen text"
        aria-label="On-screen text"
        className="font-medium"
        onChange={(e) => onChange({ text: e.target.value })}
      />
    );
  return (
    <Textarea
      value={raw}
      rows={1}
      placeholder="On-screen text"
      aria-label="On-screen text"
      title="Enter starts the second line"
      className="min-h-0 resize-none font-medium"
      onKeyDown={(e) => {
        // Two lines at most.
        if (e.key === "Enter" && raw.includes("\n")) e.preventDefault();
      }}
      onChange={(e) => {
        const v = e.target.value;
        const nl = v.indexOf("\n");
        const text = v.replace(/[ \t]*\n+[ \t]*/g, " ");
        const before =
          nl >= 0
            ? v.slice(0, nl).trim().split(/\s+/).filter(Boolean).length
            : 0;
        const breakAt = nl >= 0 && before > 0 ? before : undefined;
        setRaw(v);
        setLast(`${text}|${breakAt ?? ""}`);
        onChange({ text, breakAt });
      }}
    />
  );
}
