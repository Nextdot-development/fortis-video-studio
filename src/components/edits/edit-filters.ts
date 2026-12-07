import type { EditListItem } from "@/lib/edits";

export const FILTERS = [
  { value: "all", label: "All", test: () => true },
  { value: "review", label: "Ready to review", test: (e: EditListItem) => e.status === "review" },
  { value: "working", label: "In progress", test: (e: EditListItem) => e.status === "preparing" || e.status === "rendering" },
  { value: "done", label: "Done", test: (e: EditListItem) => e.status === "done" },
  { value: "failed", label: "Failed", test: (e: EditListItem) => e.status === "failed" },
] as const;

export type Filter = (typeof FILTERS)[number]["value"];
