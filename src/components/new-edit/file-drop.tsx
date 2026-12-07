"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  accept: string;
  multiple?: boolean;
  label: string;
  /** Accepted types, shown under the title. */
  hint: string;
  compact?: boolean;
  onFiles: (files: File[]) => void;
};

/** The whole box is a <label> around a hidden file input: click anywhere, press Enter/Space, or drop files. */
export function FileDrop({ accept, multiple, label, hint, compact, onFiles }: Props) {
  const [over, setOver] = useState(false);
  return (
    <label
      tabIndex={0}
      role="button"
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          (e.currentTarget.querySelector("input") as HTMLInputElement).click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={cn(
        "flex w-full cursor-pointer items-center rounded-lg border border-dashed border-ring transition-colors duration-150 hover:border-foreground hover:bg-accent",
        compact ? "gap-3 px-4 py-3 text-left" : "flex-col justify-center gap-3 p-6 text-center",
        over && "border-foreground bg-accent",
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full border bg-card">
        <Upload className="size-4 text-muted-foreground" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-13 text-muted-foreground">
          {hint} · {compact ? "click or drop" : `click to choose or drop ${multiple ? "files" : "a file"} here`}
        </span>
      </span>
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) onFiles(files);
          e.target.value = "";
        }}
      />
    </label>
  );
}
