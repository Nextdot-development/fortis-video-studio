"use client";

import { Search } from "lucide-react";
import { FILTERS, TYPE_CHIPS, typeOf, type Filter, type TypeFilter } from "@/components/edits/edit-filters";
import { Input } from "@/components/ui/input";
import { tabClass, tabListClass } from "@/components/ui/tabs";
import type { EditListItem } from "@/lib/edits";

type Props = {
  /** Edits matching the search (the counts are worked out from these). */
  edits: EditListItem[] | null;
  filter: Filter;
  onFilter: (f: Filter) => void;
  type: TypeFilter;
  onType: (t: TypeFilter) => void;
  q: string;
  onQ: (q: string) => void;
};

export function EditsToolbar({ edits, filter, onFilter, type, onType, q, onQ }: Props) {
  // Each row's counts follow the other row's choice: status counts within the type, type counts within the status.
  const ofType = edits?.filter((e) => type === "all" || typeOf(e) === type) ?? null;
  const status = FILTERS.find((f) => f.value === filter)!.test;
  const ofStatus = edits?.filter(status) ?? null;
  return (
    <div className="flex flex-col gap-3 border-b px-6 py-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="tablist" aria-label="Filter by status" className={tabListClass}>
        {FILTERS.map((f) => (
          <button key={f.value} type="button" role="tab" aria-selected={filter === f.value} onClick={() => onFilter(f.value)} className={tabClass}>
            {f.label}
            {ofType && <span className="text-xs text-muted-foreground tabular-nums">{ofType.filter(f.test).length}</span>}
          </button>
        ))}
      </div>
      <div className="relative w-full @c2:w-[260px]">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={q} onChange={(e) => onQ(e.target.value)} placeholder="Search title, doctor, type or hospital" aria-label="Search edits" className="pl-9" />
      </div>
    </div>
      <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-2">
        {[{ value: "all" as const, label: "All types" }, ...TYPE_CHIPS].map((c) => {
          const count = ofStatus ? (c.value === "all" ? ofStatus.length : ofStatus.filter((e) => typeOf(e) === c.value).length) : null;
          const on = type === c.value;
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={on}
              onClick={() => onType(on && c.value !== "all" ? "all" : c.value)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-13 transition-colors ${on ? "border-foreground bg-foreground text-background" : "bg-card text-foreground hover:bg-muted"}`}
            >
              {c.label}
              {count !== null && <span className={`text-xs tabular-nums ${on ? "text-background/70" : "text-muted-foreground"}`}>{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
