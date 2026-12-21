"use client";

import Link from "next/link";
import { editKind, isGuard, isPatientSpeaks } from "@/lib/edit-kinds";
import { EditActionsMenu } from "@/components/edits/edit-actions-menu";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { hospitalShortName } from "@/lib/brand/hospitals";
import { clock } from "@/lib/client/time";
import type { EditListItem } from "@/lib/edits";
import { useHospitals } from "@/hooks/use-hospitals";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const minor = "hidden @c3:table-cell";

function subLine(e: EditListItem) {
  if (e.status === "failed" && e.message) return <span className="text-destructive-hover">{e.message}</span>;
  if (e.status === "preparing" && e.message) return e.message;
  return e.speaker_name ?? (isGuard(e.kind) ? (e.hospital ? hospitalShortName(e.hospital) : "No hospital chosen yet") : isPatientSpeaks(e.kind) ? "No patient named yet" : "No doctor named yet");
}

function length(e: EditListItem) {
  if (e.original_duration === null) return "—";
  const from = clock(e.original_duration, false);
  return e.final_duration === null ? from : `${from} → ${clock(e.final_duration, false)}`;
}

type Props = { edits: EditListItem[] | null; onOpen: (id: string) => void; onDelete: (id: string) => Promise<boolean>; onRenamed?: () => void };

export function EditsTable({ edits, onOpen, onDelete, onRenamed }: Props) {
  // Hospitals the Brand page added or renamed show here too.
  useHospitals();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Edit</TableHead>
          <TableHead className={minor}>Hospital</TableHead>
          <TableHead className={minor}>Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Length</TableHead>
          <TableHead className={`${minor} text-right`}>Updated</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {edits === null
          ? [0, 1, 2, 3].map((i) => (
              <TableRow key={i}>
                <TableCell>
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="mt-2 h-3 w-32" />
                </TableCell>
                <TableCell className={minor}>
                  <Skeleton className="h-4 w-24" />
                </TableCell>
                <TableCell className={minor}>
                  <Skeleton className="h-4 w-12" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-[22px] w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-20" />
                </TableCell>
                <TableCell className={minor}>
                  <Skeleton className="ml-auto h-4 w-24" />
                </TableCell>
                <TableCell />
              </TableRow>
            ))
          : edits.map((e) => (
              <TableRow key={e.id} clickable onClick={() => onOpen(e.id)}>
                <TableCell className="max-w-[360px]">
                  <Link href={`/edits/${e.id}`} className="block truncate font-medium"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
                      ev.preventDefault();
                      onOpen(e.id);
                    }}
                  >
                    {e.title}
                  </Link>
                  <p className="truncate text-13 text-muted-foreground">{subLine(e)}</p>
                </TableCell>
                <TableCell className={`${minor} whitespace-nowrap text-muted-foreground`}>{e.hospital ? hospitalShortName(e.hospital) : "—"}</TableCell>
                <TableCell className={`${minor} text-muted-foreground`}>{editKind(e.kind)?.label ?? (e.format === "short" ? "Short" : e.format === "long" ? "Long" : "—")}</TableCell>
                <TableCell>
                  <StatusBadge status={e.status} progress={e.progress} />
                </TableCell>
                <TableCell className="text-right whitespace-nowrap tabular-nums">{length(e)}</TableCell>
                <TableCell className={`${minor} text-right whitespace-nowrap text-muted-foreground tabular-nums`}>{when(e.updated_at)}</TableCell>
                <TableCell className="w-12 text-right">
                  <EditActionsMenu edit={e} onDelete={onDelete} onRenamed={onRenamed} />
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
    </Table>
  );
}
