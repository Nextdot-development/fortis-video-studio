"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FolderOpen, Pencil, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { RenameDialog } from "@/components/ui/rename-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Category, StoredFile } from "@/lib/library";
import { cn } from "@/lib/utils";

type Group = {
  id: Category;
  label: string;
  description: string;
  files: StoredFile[];
  size: number;
};

/** 1.2 GB, 340 MB, 12 KB. */
export function bytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n <= 0) return "0 KB";
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** What deleting a file does, in words, by category. */
function consequence(f: StoredFile): string {
  const edits = f.usedBy.map((u) => `“${u.title}”`).join(", ");
  switch (f.category) {
    case "recordings":
      return f.usedBy.length
        ? `The recording is deleted from storage. ${edits} can no longer be changed or rendered again (a finished film is kept).`
        : "The recording is deleted from storage. No edit uses it.";
    case "broll":
      return `The ${f.usedBy[0]?.what ?? "b-roll"} is deleted from storage and taken out of ${edits}.`;
    case "films":
      return `The finished film is deleted from storage, and its edit ${edits} is deleted too: its b-roll, thumbnail and Myth vs Fact files, and its raw recording unless another edit uses it.`;
    case "thumbnails":
      return `The thumbnail is deleted from storage and taken off ${edits}.`;
    case "myth":
      return `The ${f.usedBy[0]?.what ?? "file"} is deleted from storage and taken off ${edits}.`;
    case "unused":
      return "The file is deleted from storage. No edit uses it.";
    case "working":
      return "It is deleted from storage. The studio makes it again when it needs it, so the next render may take longer.";
  }
}

/** Every file the studio keeps, by category, each with a way to delete it (and take it off whatever uses it). */
export function UploadsOverview() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<StoredFile | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removingMany, setRemovingMany] = useState(false);
  const [renaming, setRenaming] = useState<StoredFile | null>(null);
  // Which kind of file is shown (a chip at the top), and what the name or edit must contain.
  const [show, setShow] = useState<Category | "all">("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/library", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setGroups(body.categories);
      setError(null);
    } catch (err) {
      setError((err as Error).message || "The files could not be listed.");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const remove = async (f: StoredFile) => {
    const res = await fetch(`/api/library?file=${encodeURIComponent(f.id)}`, {
      method: "DELETE",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      return void toast.error(body.error ?? "The file could not be deleted.");
    setGroups(body.categories);
    setSelected((s) => (s.delete(f.id) ? new Set(s) : s));
    toast.success(`Deleted ${f.name} (${bytes(f.size)}).`);
  };

  const rename = async (f: StoredFile, name: string) => {
    const res = await fetch("/api/library", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: f.id, name }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      return (
        toast.error(body.error ?? "The file could not be renamed."),
        false
      );
    setGroups(body.categories);
    // An unused upload renamed on disk is a new path: its selection goes.
    if (f.rename === "file")
      setSelected((s) => (s.delete(f.id) ? new Set(s) : s));
    toast.success(
      f.rename === "edit"
        ? `Renamed the edit to ${body.name}.`
        : `Renamed to ${body.name}.`,
    );
    return true;
  };

  /** Deletes every selected file; those that could not go stay selected, with the reason. */
  const removeSelected = async (files: StoredFile[]) => {
    const res = await fetch("/api/library", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: files.map((f) => f.id) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      return void toast.error(body.error ?? "The files could not be deleted.");
    setGroups(body.categories);
    const failed = (body.failed ?? []) as { id: string; error: string }[];
    setSelected(new Set(failed.map((x) => x.id)));
    const gone = files.filter((f) => (body.deleted as string[]).includes(f.id));
    if (gone.length)
      toast.success(
        `Deleted ${gone.length} ${gone.length === 1 ? "file" : "files"} (${bytes(gone.reduce((s, f) => s + f.size, 0))}).`,
      );
    if (failed.length)
      toast.error(`${failed.length} could not be deleted: ${failed[0].error}`);
  };

  if (error)
    return (
      <Alert
        variant="error"
        title="The files could not be listed"
        action={
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        }
      >
        {error}
      </Alert>
    );
  if (!groups)
    return (
      <>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-40 rounded-lg" />
        ))}
      </>
    );

  const total = groups.reduce((s, g) => s + g.size, 0);
  const all = groups.flatMap((g) => g.files);
  const chosen = all.filter((f) => selected.has(f.id));
  const toggle = (ids: string[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const q = query.trim().toLowerCase();
  const matches = (f: StoredFile) =>
    !q ||
    f.name.toLowerCase().includes(q) ||
    f.usedBy.some((u) => u.title.toLowerCase().includes(q));
  const held = groups.filter((g) => g.files.length);
  // The groups shown: the chosen chip's (or all), each with only the files the search finds.
  const shown = held
    .filter((g) => show === "all" || g.id === show)
    .map((g) => ({ ...g, files: g.files.filter(matches) }))
    .filter((g) => g.files.length);
  const chips: {
    id: Category | "all";
    label: string;
    count: number;
    size: number;
  }[] = [
    { id: "all", label: "All", count: all.length, size: total },
    ...held.map((g) => ({
      id: g.id,
      label: g.label,
      count: g.files.length,
      size: g.size,
    })),
  ];
  return (
    <>
      {!held.length && (
        <EmptyState
          icon={FolderOpen}
          title="No files yet"
          description="Recordings, b-roll and films appear here once edits are made."
        />
      )}
      {held.length > 0 && (
        // Kept in view while scrolling a long list.
        <div className="sticky top-14 z-10 -mx-1 flex flex-col gap-3 bg-background/95 px-1 py-3 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search files or edits"
                aria-label="Search files or edits"
                className="h-8 pr-8 pl-8 text-13"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear the search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <span className="text-13 text-muted-foreground tabular-nums">
              {bytes(total)} in all
            </span>
          </div>
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Kind of file"
          >
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={show === c.id}
                onClick={() => setShow(c.id)}
                title={bytes(c.size)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-full border px-3 text-13 transition-colors",
                  show === c.id
                    ? "border-foreground bg-foreground text-background"
                    : "bg-card hover:bg-muted",
                )}
              >
                {c.label}
                <span
                  className={cn(
                    "tabular-nums",
                    show === c.id
                      ? "text-background/70"
                      : "text-muted-foreground",
                  )}
                >
                  {c.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {held.length > 0 && !shown.length && (
        <EmptyState
          icon={Search}
          title="No files found"
          description={
            q ? `Nothing matches “${query.trim()}”.` : "Nothing here."
          }
        />
      )}
      {shown.map((g) => (
        <Card key={g.id}>
          <CardHeader>
            <CardTitle>{g.label}</CardTitle>
            <CardAction>
              <Badge>
                {g.files.length} {g.files.length === 1 ? "file" : "files"} ·{" "}
                {bytes(g.size)}
              </Badge>
            </CardAction>
          </CardHeader>
          <div className="mt-5 border-t">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-0">
                    <SelectBox
                      label={`Select every file in ${g.label}`}
                      checked={
                        g.files
                          .filter((f) => !f.blocked)
                          .every((f) => selected.has(f.id)) &&
                        g.files.some((f) => !f.blocked)
                      }
                      mixed={
                        g.files.some((f) => selected.has(f.id)) &&
                        !g.files
                          .filter((f) => !f.blocked)
                          .every((f) => selected.has(f.id))
                      }
                      disabled={g.files.every((f) => f.blocked)}
                      onChange={(on) =>
                        toggle(
                          g.files.filter((f) => !f.blocked).map((f) => f.id),
                          on,
                        )
                      }
                    />
                  </TableHead>
                  <TableHead>File</TableHead>
                  <TableHead>Used by</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead>Changed</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {g.files.map((f) => (
                  <TableRow
                    key={f.id}
                    data-state={selected.has(f.id) ? "selected" : undefined}
                  >
                    <TableCell>
                      <SelectBox
                        label={`Select ${f.name}`}
                        checked={selected.has(f.id)}
                        disabled={!!f.blocked}
                        title={f.blocked ?? undefined}
                        onChange={(on) => toggle([f.id], on)}
                      />
                    </TableCell>
                    <TableCell
                      className="max-w-96 truncate font-medium"
                      title={f.name}
                    >
                      {f.name}
                    </TableCell>
                    <TableCell className="text-sm">
                      {f.usedBy.length ? (
                        f.usedBy.map((u, i) => (
                          <span key={`${u.id}-${i}`}>
                            {i > 0 && ", "}
                            <Link
                              href={`/edits/${u.id}`}
                              className="underline-offset-2 hover:underline"
                            >
                              {u.title}
                            </Link>
                            {u.what && (
                              <span className="text-muted-foreground">
                                {" "}
                                ({u.what})
                              </span>
                            )}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Nothing</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {bytes(f.size)}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                      {day(f.modified)}
                    </TableCell>
                    <TableCell className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRenaming(f)}
                        disabled={!f.rename}
                        title={
                          f.rename
                            ? `Rename ${f.name}`
                            : f.category === "working"
                              ? "Working copies cannot be renamed"
                              : "Uploaded in the last few hours: it may be in a New edit being filled in"
                        }
                        aria-label={`Rename ${f.name}`}
                      >
                        <Pencil /> Rename
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRemoving(f)}
                        disabled={!!f.blocked}
                        title={f.blocked ?? `Delete ${f.name}`}
                        aria-label={`Delete ${f.name}`}
                      >
                        <Trash2 /> Delete
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      ))}
      {chosen.length > 0 && (
        <div
          className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 self-center rounded-lg border bg-card px-4 py-3 shadow-lg"
          role="region"
          aria-label="Selected files"
        >
          <span className="text-sm font-medium">
            {chosen.length} {chosen.length === 1 ? "file" : "files"} selected ·{" "}
            {bytes(chosen.reduce((s, f) => s + f.size, 0))}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setRemovingMany(true)}
          >
            <Trash2 /> Delete selected
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={removingMany}
        title={`Delete ${chosen.length} ${chosen.length === 1 ? "file" : "files"}?`}
        description={<ManyConsequences files={chosen} />}
        confirmLabel={`Delete ${chosen.length}`}
        onConfirm={() => removeSelected(chosen)}
        onClose={() => setRemovingMany(false)}
      />
      <RenameDialog
        open={!!renaming}
        title={
          renaming?.rename === "edit"
            ? `Rename “${renaming.usedBy[0]?.title}”`
            : `Rename ${renaming?.name ?? "file"}`
        }
        description={
          renaming?.rename === "edit"
            ? "Its name comes from its edit: this renames the edit (and the finished film's download name)."
            : renaming?.rename === "file"
              ? "The file itself is renamed; its type (extension) stays the same."
              : "The name the studio shows for it. The file itself is not changed."
        }
        value={
          renaming?.rename === "edit"
            ? (renaming.usedBy[0]?.title ?? "")
            : (renaming?.name ?? "")
        }
        onSave={(name) =>
          renaming ? rename(renaming, name) : Promise.resolve(true)
        }
        onClose={() => setRenaming(null)}
      />
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.name ?? "this file"}?`}
        description={
          removing
            ? `${consequence(removing)} This frees ${bytes(removing.size)} and cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        onConfirm={() => (removing ? remove(removing) : undefined)}
        onClose={() => setRemoving(null)}
      />
    </>
  );
}

/** A checkbox for choosing files; `mixed` when some of a category are chosen. */
function SelectBox({
  label,
  checked,
  mixed = false,
  disabled,
  title,
  onChange,
}: {
  label: string;
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  title?: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40"
      aria-label={label}
      title={title}
      checked={checked}
      disabled={disabled}
      ref={(el) => {
        if (el) el.indeterminate = mixed;
      }}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** What deleting the chosen files does: how much space comes back, and which edits are touched. */
function ManyConsequences({ files }: { files: StoredFile[] }) {
  const size = files.reduce((s, f) => s + f.size, 0);
  const recordings = files.filter(
    (f) => f.category === "recordings" && f.usedBy.length,
  );
  const films = files.filter((f) => f.category === "films");
  const touched = [
    ...new Map(
      files
        .filter((f) => f.category !== "working")
        .flatMap((f) => f.usedBy)
        .map((u) => [u.id, u.title]),
    ).values(),
  ];
  return (
    <span className="flex flex-col gap-2">
      <span>
        They are deleted from storage, freeing {bytes(size)}. This cannot be
        undone.
      </span>
      {recordings.length > 0 && (
        <span className="font-medium">
          {recordings.length}{" "}
          {recordings.length === 1
            ? "is a raw recording"
            : "are raw recordings"}{" "}
          in use:{" "}
          {recordings
            .flatMap((f) => f.usedBy.map((u) => `“${u.title}”`))
            .join(", ")}{" "}
          can no longer be changed or rendered again.
        </span>
      )}
      {films.length > 0 && (
        <span className="font-medium">
          {films.length}{" "}
          {films.length === 1
            ? "is a finished film: its edit is"
            : "are finished films: their edits are"}{" "}
          deleted too ({films.map((f) => `“${f.usedBy[0]?.title}”`).join(", ")}
          ), with their b-roll, thumbnails and raw recordings no other edit
          uses.
        </span>
      )}
      {touched.length > 0 && (
        <span>
          Files are taken off: {touched.map((t) => `“${t}”`).join(", ")}.
        </span>
      )}
    </span>
  );
}
