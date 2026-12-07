import { Badge, type Tone } from "@/components/ui/badge";

export const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  preparing: "Preparing",
  review: "Ready to review",
  rendering: "Rendering",
  done: "Done",
  failed: "Failed",
};

const TONES: Record<string, Tone> = { draft: "idle", preparing: "info", review: "warn", rendering: "info", done: "ok", failed: "bad" };

export function StatusBadge({ status, progress }: { status: string; progress?: number }) {
  const busy = status === "preparing" || status === "rendering";
  return (
    <Badge tone={TONES[status] ?? "idle"} busy={busy}>
      {STATUS_LABELS[status] ?? status}
      {busy && progress !== undefined && progress > 0 && ` ${Math.round(progress * 100)}%`}
    </Badge>
  );
}
