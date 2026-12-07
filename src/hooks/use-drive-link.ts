"use client";

import { useCallback, useState } from "react";

export type DriveFile = { id: string; name: string };

/** A Google Drive link checked on the server: shows which files will be downloaded. */
export function useDriveLink() {
  const [url, setUrl] = useState("");
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (link: string) => {
    setUrl(link);
    setFiles(null);
    setError(null);
    if (!link.trim()) return;
    setChecking(true);
    try {
      const res = await fetch("/api/drive", { method: "POST", body: JSON.stringify({ url: link.trim() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setFiles(body.files);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }, []);

  const clear = useCallback(() => {
    setUrl("");
    setFiles(null);
    setError(null);
  }, []);

  return { url, setUrl, files, checking, error, check, clear, ready: !!files?.length };
}
