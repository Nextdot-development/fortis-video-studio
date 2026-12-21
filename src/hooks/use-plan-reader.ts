"use client";

import { useCallback, useState } from "react";
import type { Plan } from "@/lib/plan/types";

/** Sends a planning document to the server and keeps what it read. */
export function usePlanReader(onRead?: (plan: Plan) => void) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A link that could not be read for want of the internet: read once the computer is back online. */
  const [pending, setPending] = useState<string | null>(null);

  const read = useCallback(
    async (input: { file: File } | { text: string } | { url: string }) => {
      setLoading(true);
      setError(null);
      setPending(null);
      try {
        let init: RequestInit;
        if ("file" in input) {
          const form = new FormData();
          form.set("file", input.file);
          init = { method: "POST", body: form };
        } else init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) };
        const res = await fetch("/api/plan", init);
        const body = await res.json();
        if (!res.ok && body.offline) {
          setPending(body.url);
          return;
        }
        if (!res.ok) throw new Error(body.error);
        setPlan(body.plan);
        setSource(body.source);
        onRead?.(body.plan);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [onRead],
  );

  const clear = useCallback(() => {
    setPlan(null);
    setSource(null);
    setError(null);
    setPending(null);
  }, []);

  return { plan, source, loading, error, pending, read, clear };
}
