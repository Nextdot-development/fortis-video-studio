"use client";

import { Check, CircleX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { useAutosave } from "@/hooks/use-autosave";

type Props = {
  state: ReturnType<typeof useAutosave>;
  onReset?: () => void;
  resetLabel?: string;
  /** The edit already has a film: after a change, say it needs rendering again. */
  rendered?: boolean;
};

/** Sits under an editable section: what happened to the last change, then Save now and Reset. */
export function AutosaveBar({ state, onReset, resetLabel = "Reset", rendered }: Props) {
  const { status, error, dirty, changed, saveNow } = state;
  const savedNote = rendered && changed ? "Render again to see it in the film." : null;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-4">
      <p className="mr-auto flex min-w-0 items-center gap-1.5 text-13" role="status">
        {status === "saving" && (
          <>
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            <span className="text-muted-foreground">Saving…</span>
          </>
        )}
        {status === "saved" && (
          <>
            <Check className="size-3.5 text-[#15803d]" />
            <span className="text-[#15803d]">Saved</span>
            {savedNote && <span className="text-muted-foreground">· {savedNote}</span>}
          </>
        )}
        {status === "error" && (
          <>
            <CircleX className="size-3.5 shrink-0 text-destructive" />
            <span className="text-destructive-hover">{error}</span>
          </>
        )}
      </p>
      <Button variant="outline" size="sm" onClick={() => void saveNow()} disabled={!dirty}>
        Save now
      </Button>
      {onReset && (
        <Button variant="ghost" size="sm" onClick={onReset}>
          {resetLabel}
        </Button>
      )}
    </div>
  );
}
