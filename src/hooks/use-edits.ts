"use client";

import { useCallback, useEffect, useState } from "react";
import type { EditListItem } from "@/lib/edits";

const BUSY = new Set(["preparing", "rendering"]);

/** Every edit, polled while anything is working. Search and filters run in the page. */
export function useEdits() {
  const [edits, setEdits] = useState<EditListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/edits", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setEdits((await res.json()).edits);
      setError(null);
    } catch {
      setError("The list of edits could not be loaded. Check that the studio is running, then try again.");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const busy = edits?.some((e) => BUSY.has(e.status)) ?? false;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [busy, load]);

  const remove = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/edits/${id}`, { method: "DELETE" });
      await load();
      return res.ok;
    },
    [load],
  );

  return { edits, error, reload: load, remove };
}
