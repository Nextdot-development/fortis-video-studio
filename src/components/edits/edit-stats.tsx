import { StatCard, StatGrid } from "@/components/ui/stat-card";
import type { EditListItem } from "@/lib/edits";

export function EditStats({ edits }: { edits: EditListItem[] | null }) {
  const n = (test: (e: EditListItem) => boolean) => (edits ? edits.filter(test).length : null);
  const working = n((e) => e.status === "preparing" || e.status === "rendering");
  const downloaded = n((e) => e.status === "done" && !!e.film_downloaded_at);
  return (
    <StatGrid>
      <StatCard label="Ready to review" value={n((e) => e.status === "review")} />
      <StatCard label="In progress" value={working} />
      <StatCard label="Finished films" value={n((e) => e.status === "done")} sub={downloaded === null ? "" : `${downloaded} downloaded`} />
    </StatGrid>
  );
}
