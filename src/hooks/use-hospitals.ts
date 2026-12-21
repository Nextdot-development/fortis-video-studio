"use client";

import { useEffect, useState } from "react";
import { HOSPITALS, onHospitals, setHospitals, type Hospital } from "@/lib/brand/hospitals";

let loaded = false;
let loading: Promise<void> | null = null;

/** Fetches the hospital list (the Brand page can change it) and puts it where every hospital helper reads it. */
export function loadHospitals(force = false): Promise<void> {
  if (loaded && !force) return Promise.resolve();
  loading ??= fetch("/api/brand/hospitals", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b: { hospitals?: Hospital[] } | null) => {
      if (b?.hospitals?.length) setHospitals(b.hospitals);
      loaded = true;
    })
    .catch(() => {})
    .finally(() => (loading = null));
  return loading;
}

/** The hospitals now; the component shows again when the list arrives or changes. */
export function useHospitals(): Hospital[] {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const off = onHospitals(() => setVersion((v) => v + 1));
    void loadHospitals();
    return off;
  }, []);
  return HOSPITALS;
}
