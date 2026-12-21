"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Props = {
  open: boolean;
  title: string;
  /** What the new name changes, in words. */
  description?: React.ReactNode;
  value: string;
  /** Saves the name; false keeps the dialog open (the caller says what went wrong). */
  onSave: (name: string) => Promise<boolean>;
  onClose: () => void;
};

/** Native <dialog> with one text box: Enter saves, Esc and Cancel close it. */
export function RenameDialog({ open, title, description, value, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(value);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setName(value);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, value]);

  const save = async () => {
    const n = name.trim();
    if (!n || n === value) return onClose();
    setBusy(true);
    const ok = await onSave(n).catch(() => false);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !busy && onClose()}
      aria-labelledby="rename-title"
      className="m-auto w-[calc(100vw-32px)] max-w-[480px] rounded-lg border bg-card p-6 text-left font-normal whitespace-normal text-foreground shadow-lg open:animate-fade-in"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 id="rename-title" className="text-lg font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {description && <p className="mt-2 text-sm text-muted-foreground">{description}</p>}
        <Input className="mt-4" value={name} onChange={(e) => setName(e.target.value)} aria-label="New name" maxLength={120} autoFocus disabled={busy} />
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy && <Loader2 className="animate-spin" />}
            Rename
          </Button>
        </div>
      </form>
    </dialog>
  );
}
