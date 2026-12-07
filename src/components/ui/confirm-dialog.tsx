"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  open: boolean;
  title: string;
  /** Says exactly what will happen. */
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<unknown>;
  onClose: () => void;
};

/** Native <dialog>: Esc and the Cancel button close it; the action waits for its work before closing. */
export function ConfirmDialog({ open, title, description, confirmLabel, destructive = true, onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !busy && onClose()}
      aria-labelledby="confirm-title"
      className="m-auto w-[calc(100vw-32px)] max-w-[440px] rounded-lg border bg-card p-6 text-left font-normal whitespace-normal text-foreground shadow-lg open:animate-fade-in"
    >
      <h2 id="confirm-title" className="text-lg font-semibold tracking-[-0.01em]">
        {title}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy} autoFocus>
          Cancel
        </Button>
        <Button
          variant={destructive ? "destructive" : "default"}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
              onClose();
            }
          }}
        >
          {busy && <Loader2 className="animate-spin" />}
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
