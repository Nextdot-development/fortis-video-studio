import { hospitalName, hospitalShortName } from "@/lib/brand/hospitals";
import { EDIT_KINDS, editKind, type EditKind } from "@/lib/edit-kinds";
import type { EditListItem } from "@/lib/edits";

export const FILTERS = [
  { value: "all", label: "All", test: () => true },
  { value: "review", label: "Ready to review", test: (e: EditListItem) => e.status === "review" },
  { value: "working", label: "In progress", test: (e: EditListItem) => e.status === "preparing" || e.status === "rendering" },
  { value: "done", label: "Done", test: (e: EditListItem) => e.status === "done" },
  { value: "failed", label: "Failed", test: (e: EditListItem) => e.status === "failed" },
] as const;

export type Filter = (typeof FILTERS)[number]["value"];

/** An edit's type: what was chosen on New edit, or for older edits the shape of the film. */
export const typeOf = (e: Pick<EditListItem, "kind" | "format">): EditKind | null => e.kind ?? (e.format === "short" ? "short" : e.format === "long" ? "long" : null);

/** The type chips: every type there is, labelled short enough for a chip. */
export const TYPE_CHIPS: { value: EditKind; label: string }[] = EDIT_KINDS.map((k) => ({
  value: k.id,
  label: k.label.replace(/^Patient testimonial/, "Testimonial").replace(/^Long patient testimonial/, "Long testimonial"),
}));
export type TypeFilter = EditKind | "all";

/**
 * Whether an edit matches a search: every word typed must be in its title, the doctor's name, its type (full name or
 * chip name, so "myth", "bg cut", "testimonial", "doctor tells" all work) or its hospital.
 */
export function matchesSearch(e: EditListItem, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const type = typeOf(e);
  const hay = [
    e.title,
    e.speaker_name ?? "",
    type ? (editKind(type)?.label ?? "") : "",
    TYPE_CHIPS.find((c) => c.value === type)?.label ?? "",
    type === "long" ? "long video" : "",
    e.hospital ? `${hospitalName(e.hospital)} ${hospitalShortName(e.hospital)}` : "",
  ]
    .join(" ")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}
