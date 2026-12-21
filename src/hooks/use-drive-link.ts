"use client";

import { useCallback, useRef, useState } from "react";

export type DriveFile = { id: string; name: string };

/** A Google Drive or Docs link worth checking (not half typed). */
export const looksLikeDriveLink = (s: string) => /^https?:\/\/(drive|docs)\.google\.com\/\S{10,}/i.test(s.trim());

/** A Google Drive link checked on the server: shows which files will be downloaded. */
export function useDriveLink() {
  const [url, setUrl] = useState("");
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Checked without the internet: taken as it is, downloaded once the computer is back online. */
  const [offline, setOffline] = useState(false);

  const check = useCallback(async (link: string) => {
    setUrl(link);
    setFiles(null);
    setError(null);
    setOffline(false);
    if (!link.trim()) return;
    setChecking(true);
    try {
      const res = await fetch("/api/drive", { method: "POST", body: JSON.stringify({ url: link.trim() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setFiles(body.files);
      setOffline(!!body.offline);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }, []);

  // Checked by itself a moment after the link is typed or pasted (no button to press).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setLink = useCallback(
    (link: string) => {
      setUrl(link);
      setFiles(null);
      setError(null);
      setOffline(false);
      if (timer.current) clearTimeout(timer.current);
      if (looksLikeDriveLink(link)) timer.current = setTimeout(() => void check(link), 400);
    },
    [check],
  );

  const clear = useCallback(() => {
    setUrl("");
    setFiles(null);
    setError(null);
    setOffline(false);
  }, []);

  return { url, setUrl: setLink, files, checking, error, check, clear, offline, ready: !!files?.length || (offline && !!files) };
}
