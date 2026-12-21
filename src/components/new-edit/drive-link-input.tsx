"use client";

import { useId } from "react";
import { CircleCheck, CloudDownload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { useDriveLink } from "@/hooks/use-drive-link";

type Props = {
  drive: ReturnType<typeof useDriveLink>;
  label?: string;
  compact?: boolean;
  /** Offered once the link is checked: starts the download straight away. */
  onDownload?: () => void;
};

export function DriveLinkInput({ drive, label = "Google Drive link", compact, onDownload }: Props) {
  const id = useId();
  const named = drive.files?.some((f) => f.name);
  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void drive.check(drive.url);
        }}
      >
        <Field label={label} htmlFor={id} error={drive.error}>
          <div className="flex gap-2">
            <Input
              id={id}
              value={drive.url}
              onChange={(e) => drive.setUrl(e.target.value)}
              // Checked by itself; leaving the box checks a link that does not look like Drive's (to say why).
              onBlur={() => drive.url.trim() && !drive.files && !drive.checking && !drive.error && void drive.check(drive.url)}
              placeholder="https://drive.google.com/…"
              aria-invalid={!!drive.error}
            />
            {drive.checking && <Loader2 className="size-4 shrink-0 animate-spin self-center text-muted-foreground" aria-label="Checking the link" />}
          </div>
        </Field>
      </form>
      {drive.offline && <p className="text-13 text-muted-foreground">No internet now: the link is kept, and its files download by themselves once the computer is back online.</p>}
      {drive.files && !drive.offline && (
        <div className="text-13">
          <p className="flex items-center gap-1.5 text-[#15803d]">
            <CircleCheck className="size-3.5" />
            {onDownload
              ? drive.files.length === 1
                ? "File found."
                : `${drive.files.length} files found, joined in this order:`
              : drive.files.length === 1 && !drive.files[0].name
                ? "File found. It downloads on the server when you create the edit."
                : `${drive.files.length} file${drive.files.length > 1 ? "s" : ""} found. They download on the server${drive.files.length > 1 ? ", joined in this order:" : "."}`}
          </p>
          {!compact && named && drive.files.length > 1 && (
            <ol className="mt-1 list-decimal pl-8 text-muted-foreground">
              {drive.files.map((f) => (
                <li key={f.id}>{f.name}</li>
              ))}
            </ol>
          )}
          {onDownload && (
            <Button type="button" variant="outline" className="mt-3" onClick={onDownload}>
              <CloudDownload /> Download now
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
