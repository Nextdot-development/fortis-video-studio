"use client";

import { useCallback, useEffect, useState } from "react";
import type { Broll, Edit, Recording } from "@/lib/edits";

export type FullEdit = Edit & { brolls: Broll[]; recording: Recording | null };

/** One edit, polled while it is preparing or rendering. */
export function useEdit(id: string) {
  const [edit, setEdit] = useState<FullEdit | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/edits/${id}`, { cache: "no-store" });
      if (res.status === 404) return setMissing(true);
      if (!res.ok) throw new Error();
      setEdit((await res.json()).edit);
      setError(null);
    } catch {
      setError("The studio did not answer. Check that it is running, then try again.");
    }
  }, [id]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const busy = edit?.status === "preparing" || edit?.status === "rendering";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [busy, load]);

  /** Sends a request that answers with `{ edit }`; returns true or the error message. */
  const send = useCallback(async (url: string, method: string, body?: unknown): Promise<true | string> => {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!res) return "The studio did not answer. Your change is kept here; try Save now.";
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return json.error ?? "Could not save. Try Save now.";
    if (json.edit) setEdit(json.edit);
    return true;
  }, []);

  const save = useCallback((patch: Partial<Edit>) => send(`/api/edits/${id}`, "PATCH", patch), [id, send]);

  return { edit, missing, error, reload: load, save, send };
}
