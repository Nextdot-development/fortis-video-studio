"use client";

import { Search } from "lucide-react";
import { FILTERS, type Filter } from "@/components/edits/edit-filters";
import { Input } from "@/components/ui/input";
import { tabClass, tabListClass } from "@/components/ui/tabs";
import type { EditListItem } from "@/lib/edits";

type Props = {
  edits: EditListItem[] | null;
  filter: Filter;
  onFilter: (f: Filter) => void;
  q: string;
  onQ: (q: string) => void;
};

export function EditsToolbar({ edits, filter, onFilter, q, onQ }: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4">
      <div role="tablist" aria-label="Filter by status" className={tabListClass}>
        {FILTERS.map((f) => (
          <button key={f.value} type="button" role="tab" aria-selected={filter === f.value} onClick={() => onFilter(f.value)} className={tabClass}>
            {f.label}
            {edits && <span className="text-xs text-muted-foreground tabular-nums">{edits.filter(f.test).length}</span>}
          </button>
        ))}
      </div>
      <div className="relative w-full @c2:w-[260px]">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={q} onChange={(e) => onQ(e.target.value)} placeholder="Search title or doctor" aria-label="Search edits" className="pl-9" />
      </div>
    </div>
  );
}
