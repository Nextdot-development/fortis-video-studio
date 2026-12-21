"use client";

import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useSync } from "@/hooks/use-sync";
import { cn } from "@/lib/utils";

const changes = (n: number) => `${n} change${n === 1 ? "" : "s"}`;

/** Sidebar line: everything saved online, or working offline with changes waiting. */
export function SyncStatus() {
  const { state, busy, syncNow } = useSync();
  if (!state?.enabled) return null;
  const waiting = state.pending > 0;
  const offline = !state.online;
  const title = offline
    ? `Working offline. Everything is saved on this computer${waiting ? `; ${changes(state.pending)} will be saved online when the internet is back` : ""}.`
    : waiting
      ? `Saving ${changes(state.pending)} online.`
      : "Everything is saved online too.";
  return (
    <div className="flex items-center gap-2 px-2 py-[7px] text-sm text-muted-foreground" title={state.error ? `${title}\n${state.error}` : title}>
      {offline ? <CloudOff className="size-4 text-warn" /> : <Cloud className="size-4" />}
      <span className="min-w-0 flex-1 truncate">{offline ? (waiting ? `Offline · ${changes(state.pending)} waiting` : "Offline") : waiting ? `Saving ${changes(state.pending)}` : "Saved online"}</span>
      <button
        type="button"
        onClick={syncNow}
        disabled={busy}
        aria-label="Save online now"
        className="rounded-sm p-1 transition-colors duration-150 hover:bg-accent hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
      </button>
    </div>
  );
}
