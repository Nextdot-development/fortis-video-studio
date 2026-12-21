"use client";

import { useCallback, useEffect, useState } from "react";
import type { DriveImport } from "@/lib/drive-import";

/** Downloads a Google Drive file or folder on the server as soon as it is started, with progress. */
export function useDriveImport() {
  const [job, setJob] = useState<DriveImport | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** One link, or several (their files joined in that order). */
  const start = useCallback(async (url: string | string[]) => {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/drive/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Array.isArray(url) ? { urls: url } : { url }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setJob(body.import);
    } catch (err) {
      setError((err as Error).message || "The download could not start. Try again.");
    } finally {
      setStarting(false);
    }
  }, []);

  const id = job?.id;
  const downloading = job?.status === "downloading";
  useEffect(() => {
    if (!id || !downloading) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/drive/import/${id}`, { cache: "no-store" }).catch(() => null);
      if (res?.ok) setJob((await res.json()).import);
    }, 1000);
    return () => clearInterval(t);
  }, [id, downloading]);

  /** Stops the download and deletes what arrived. */
  const cancel = useCallback(async () => {
    if (id) await fetch(`/api/drive/import/${id}`, { method: "DELETE" }).catch(() => {});
    setJob(null);
  }, [id]);

  const received = job?.files.reduce((n, f) => n + f.received, 0) ?? 0;
  const total = job?.files.every((f) => f.total) ? job.files.reduce((n, f) => n + (f.total ?? 0), 0) : null;
  return {
    job,
    starting,
    error: error ?? (job?.status === "failed" ? job.error : null),
    start,
    cancel,
    downloading: starting || downloading,
    ready: job?.status === "done",
    /** Finished files as recording references. */
    refs: job?.status === "done" ? job.done : [],
    progress: total ? received / total : null,
    received,
    total,
  };
}
