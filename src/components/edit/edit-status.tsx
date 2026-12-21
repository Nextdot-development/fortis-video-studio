import { isGuard, isPatientSpeaks } from "@/lib/edit-kinds";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import type { FullEdit } from "@/hooks/use-edit";

/** Preparing progress, or what went wrong. */
export function EditStatus({ edit }: { edit: FullEdit }) {
  if (edit.status === "preparing")
    return (
      <div className="space-y-3 rounded-lg border bg-card px-6 py-5 shadow-sm">
        <p className="flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin text-muted-foreground" /> {edit.message ?? "Preparing the recording…"}
        </p>
        <Progress value={Math.max(2, edit.progress * 100)} aria-label="Preparing" />
      </div>
    );
  if (edit.status === "failed")
    return (
      <Alert variant="error" title="The film could not be made">
        {edit.message} Change what it mentions, then render again.
      </Alert>
    );
  return null;
}

/** "Dr Name, Designation · Hospital · 5 h ago" */
export function editMeta(edit: FullEdit, hospital: string | null, age: string) {
  const who = [edit.speaker.name, edit.speaker.designation].filter(Boolean).join(", ");
  return [who || (isGuard(edit.kind) ? null : isPatientSpeaks(edit.kind) ? "No patient named yet" : "No doctor named yet"), hospital, `updated ${age}`].filter(Boolean).join(" · ");
}
