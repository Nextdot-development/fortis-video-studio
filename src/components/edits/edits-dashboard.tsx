"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Film, SearchX } from "lucide-react";
import { EditSheet } from "@/components/edit/edit-sheet";
import { NewEditSheet } from "@/components/new-edit/new-edit-sheet";
import { EditStats } from "@/components/edits/edit-stats";
import { FILTERS, type Filter } from "@/components/edits/edit-filters";
import { EditsTable } from "@/components/edits/edits-table";
import { NewEditMenu } from "@/components/edits/new-edit-menu";
import { EditsToolbar } from "@/components/edits/edits-toolbar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useEdits } from "@/hooks/use-edits";
import { isEditKind } from "@/lib/edit-kinds";

export function EditsDashboard() {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const { edits, error, reload, remove } = useEdits();
  // The open sheet lives in the URL (?edit=<id> or ?new=1), so links, refresh and Back all work.
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("edit");
  const creating = params.has("new");
  // ?new=<type> from the New edit menu; ?new=1 (the sidebar) leaves the type to choose in the sheet.
  const newKind = params.get("new");
  const open = (id: string | null) => router.replace(id ? `/?edit=${id}` : "/", { scroll: false });

  const needle = q.trim().toLowerCase();
  const test = FILTERS.find((f) => f.value === filter)!.test;
  const searched = edits?.filter((e) => !needle || e.title.toLowerCase().includes(needle) || (e.speaker_name ?? "").toLowerCase().includes(needle)) ?? null;
  const shown = searched?.filter(test) ?? null;

  return (
    <>
      <EditStats edits={edits} />
      {error && (
        <Alert variant="error" title="Edits could not be loaded" action={<Button variant="outline" size="sm" onClick={() => void reload()}>Try again</Button>}>
          {error}
        </Alert>
      )}
      {!(error && !edits) && (
      <Card>
        <EditsToolbar edits={searched} filter={filter} onFilter={setFilter} q={q} onQ={setQ} />
        {edits?.length === 0 ? (
          <EmptyState
            icon={Film}
            title="No edits yet"
            description="Upload a recording and its planning document to make your first film."
            action={<NewEditMenu />}
          />
        ) : shown?.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No edits match"
            description="Nothing matches this search and status. Clear them to see every edit."
            action={
              <Button variant="outline" onClick={() => (setQ(""), setFilter("all"))}>
                Clear search and filter
              </Button>
            }
          />
        ) : (
          <EditsTable edits={shown} onOpen={open} onDelete={remove} />
        )}
      </Card>
      )}
      {creating && (
        <NewEditSheet
          key={newKind ?? ""}
          initialKind={isEditKind(newKind) ? newKind : null}
          onClose={() => open(null)}
          onCreated={(id) => {
            void reload();
            open(id);
          }}
        />
      )}
      {openId && <EditSheet key={openId} id={openId} onClose={() => {
            open(null);
            void reload();
          }} onChanged={() => void reload()} />}
    </>
  );
}
