"use client";

import { useCallback, useEffect, useState } from "react";
import type { Doctor } from "@/lib/brand/doctor-match";

// One list for the whole page, brought up to date each time it is opened; every user of the hook sees changes made on the Brand page.
let cached: Doctor[] | null = null;
let loading: Promise<Doctor[]> | null = null;
const listeners = new Set<(d: Doctor[]) => void>();

const publish = (d: Doctor[]) => {
  cached = d;
  for (const l of listeners) l(d);
};

async function fetchDoctors(): Promise<Doctor[]> {
  const res = await fetch("/api/brand/doctors", { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as { doctors?: Doctor[]; error?: string };
  if (!res.ok) throw new Error(body.error ?? "The doctors could not be loaded.");
  return body.doctors ?? [];
}

/** The doctors the name plate can be filled from, and a way to change the list (Brand page). */
export function useDoctors() {
  const [doctors, setDoctors] = useState<Doctor[] | null>(cached);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listeners.add(setDoctors);
    // What is known is shown at once, then brought up to date: the list may have been changed elsewhere meanwhile.
    const known = !!cached;
    loading ??= fetchDoctors().finally(() => (loading = null));
    loading.then(publish, (err: Error) => {
      if (!known) setError(err.message);
    });
    return () => void listeners.delete(setDoctors);
  }, []);

  /** Sends a change; the server answers with the whole list. */
  const change = useCallback(async (url: string, method: string, body?: unknown): Promise<true | string> => {
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const out = (await res.json().catch(() => ({}))) as { doctors?: Doctor[]; error?: string };
      if (!res.ok) return out.error ?? "Could not save. Try again.";
      if (out.doctors) publish(out.doctors);
      return true;
    } catch {
      return "Could not reach the studio. Try again.";
    }
  }, []);

  return { doctors, error, change };
}
