"use client";

import Link from "next/link";
import { useState } from "react";
import { Download, ExternalLink, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RenameDialog } from "@/components/ui/rename-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { EditListItem } from "@/lib/edits";

type Props = { edit: EditListItem; onDelete: (id: string) => Promise<boolean>; onRenamed?: () => void };

export function EditActionsMenu({ edit, onDelete, onRenamed }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [renaming, setRenaming] = useState(false);
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${edit.title}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem asChild>
            <Link href={`/edits/${edit.id}`}>
              <ExternalLink /> Open
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!edit.has_film} asChild={edit.has_film}>
            {edit.has_film ? (
              <a href={`/api/edits/${edit.id}/film`}>
                <Download /> Download film
              </a>
            ) : (
              <span>
                <Download /> Download film
              </span>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameDialog
        open={renaming}
        title={`Rename “${edit.title}”`}
        description="The finished film downloads under this name too."
        value={edit.title}
        onClose={() => setRenaming(false)}
        onSave={async (title) => {
          const res = await fetch(`/api/edits/${edit.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) return toast.error(body.error ?? "The edit could not be renamed."), false;
          toast.success(`Renamed to ${title}.`);
          onRenamed?.();
          return true;
        }}
      />
      <ConfirmDialog
        open={confirm}
        title={`Delete “${edit.title}”?`}
        description="This removes the edit, its finished film and its b-roll. The raw recording is removed too unless another edit uses it. This can’t be undone."
        confirmLabel="Delete edit"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          if (await onDelete(edit.id)) toast.success(`Deleted ${edit.title}.`);
          else toast.error(`Could not delete ${edit.title}. Try again.`);
        }}
      />
    </div>
  );
}
