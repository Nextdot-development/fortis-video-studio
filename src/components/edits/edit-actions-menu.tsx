"use client";

import Link from "next/link";
import { useState } from "react";
import { Download, ExternalLink, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { EditListItem } from "@/lib/edits";

type Props = { edit: EditListItem; onDelete: (id: string) => Promise<boolean> };

export function EditActionsMenu({ edit, onDelete }: Props) {
  const [confirm, setConfirm] = useState(false);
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
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
