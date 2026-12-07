"use client";

import Link from "next/link";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EDIT_KINDS } from "@/lib/edit-kinds";

/** "New edit" opens a menu of what can be made (like YouTube Studio's Create); each opens the New edit sheet for it. */
export function NewEditMenu() {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button>
          <Plus /> New edit <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {EDIT_KINDS.map((k) => (
          <DropdownMenuItem key={k.id} asChild>
            <Link href={`/?new=${k.id}`} scroll={false}>
              {k.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
