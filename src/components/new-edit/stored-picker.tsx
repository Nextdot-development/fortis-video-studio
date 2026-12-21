"use client";

import { useEffect, useState } from "react";
import { Check, FileVideo, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatBytes } from "@/lib/client/upload";
import { clock } from "@/lib/client/time";
import type { ReusableFile } from "@/lib/stored-files";
import { cn } from "@/lib/utils";

type Props = {
  kind: "recording" | "broll";
  onPick: (f: ReusableFile) => void;
  /** Ids already chosen, ticked. */
  picked?: string[];
};

/** Files already in the studio (the Uploads page), to use again: a picture, the name and the edit each is in. */
export function StoredPicker({ kind, onPick, picked = [] }: Props) {
  const [files, setFiles] = useState<ReusableFile[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let live = true;
    fetch(`/api/library/reusable?kind=${kind}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const body = (await r.json()) as { files: ReusableFile[] };
        if (live) setFiles(body.files);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [kind]);

  if (error) return <p className="text-13 text-destructive-hover">Uploads could not be opened. Try again.</p>;
  if (!files)
    return (
      <p className="flex items-center gap-2 text-13 text-muted-foreground" role="status">
        <Loader2 className="size-3.5 animate-spin" /> Opening Uploads…
      </p>
    );
  if (!files.length) return <p className="text-13 text-muted-foreground">Nothing in Uploads yet.</p>;

  const q = query.trim().toLowerCase();
  const shown = q ? files.filter((f) => `${f.name} ${f.usedIn ?? ""}`.toLowerCase().includes(q)) : files;
  return (
    <div className="rounded-sm border">
      <div className="relative border-b p-2">
        <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by file or edit" aria-label="Search Uploads" className="pl-9" />
      </div>
      <ul className="max-h-80 overflow-y-auto p-1">
        {shown.map((f) => {
          const on = picked.includes(f.id);
          return (
            <li key={f.id}>
              <button
                type="button"
                aria-pressed={on}
                disabled={on}
                onClick={() => onPick(f)}
                className={cn("flex w-full items-center gap-3 rounded-xs p-2 text-left transition-colors hover:bg-muted", on && "bg-muted")}
              >
                <Frame id={f.id} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium" title={f.name}>
                    {f.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums" title={f.usedIn ?? undefined}>
                    {[f.photo ? "Picture" : f.duration ? clock(f.duration, false) : null, formatBytes(f.size), f.usedIn ?? "Not used by any edit"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {on && <Check className="size-4 shrink-0" aria-label="Chosen" />}
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="px-3 py-6 text-center text-13 text-muted-foreground">No file matches.</li>}
      </ul>
    </div>
  );
}

function Frame({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xs bg-muted">
      {failed ? (
        <FileVideo className="size-4 text-muted-foreground" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/library/reusable?frame=${encodeURIComponent(id)}`} alt="" loading="lazy" className="size-full object-contain" onError={() => setFailed(true)} />
      )}
    </span>
  );
}
