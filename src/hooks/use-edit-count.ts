"use client";

import { useEffect, useState } from "react";

/** Number of edits, refreshed whenever the page changes. */
export function useEditCount(pathname: string | null) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/edits", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => live && body && setCount(body.edits.length))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);
  return count;
}
