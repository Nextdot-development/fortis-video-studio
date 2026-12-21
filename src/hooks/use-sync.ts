"use client";

import { useCallback, useEffect, useState } from "react";
import type { SyncState } from "@/lib/db/sync";

/** The online copy's state, checked every 15 s and whenever the browser goes on or off line. */
export function useSync() {
  const [state, setState] = useState<SyncState | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (method: "GET" | "POST" = "GET") => {
    const r = await fetch("/api/sync", { method, cache: "no-store" }).catch(() => null);
    if (r?.ok) setState(await r.json());
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 15_000);
    const online = () => void load("POST");
    window.addEventListener("online", online);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener("online", online);
    };
  }, [load]);
  const syncNow = useCallback(async () => {
    setBusy(true);
    await load("POST");
    setBusy(false);
  }, [load]);
  return { state, busy, syncNow };
}
