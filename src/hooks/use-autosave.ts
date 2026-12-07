"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type AutosaveStatus = "saved" | "saving" | "error";

type Options<T> = {
  value: T;
  /** What the server has now; when it equals `value` there is nothing to save. */
  saved: T;
  save: (value: T) => Promise<true | string>;
  delay?: number;
};

/**
 * JSON with object keys sorted, so two equal values always compare equal: the database hands objects back with
 * their keys in its own order ({ to, from } for { from, to }), which must not count as an unsaved change.
 */
export function stableKey(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x,
  );
}

/** Saves `value` about a second after it stops changing. A failed value is not retried until it changes again. */
export function useAutosave<T>({ value, saved, save, delay = 1000 }: Options<T>) {
  const key = stableKey(value);
  const dirty = key !== stableKey(saved);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [inFlight, setInFlight] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const latest = useRef({ value, save });
  useEffect(() => {
    latest.current = { value, save };
  });

  const saveNow = useCallback(async () => {
    const { value: v, save: send } = latest.current;
    const k = stableKey(v);
    setInFlight(k);
    const result = await send(v).catch((err: Error) => err.message);
    setInFlight(null);
    setError(result === true ? null : { key: k, message: result || "Could not save." });
    if (result === true) setChanged(true);
  }, []);

  useEffect(() => {
    if (!dirty || inFlight === key || error?.key === key) return;
    const t = setTimeout(() => void saveNow(), delay);
    return () => clearTimeout(t);
  }, [key, dirty, inFlight, error?.key, delay, saveNow]);

  const failed = error && error.key === key;
  const status: AutosaveStatus = failed ? "error" : dirty || inFlight ? "saving" : "saved";
  /** `changed`: something was saved since the section opened. */
  return { status, error: failed ? error.message : null, dirty, changed, saveNow };
}
