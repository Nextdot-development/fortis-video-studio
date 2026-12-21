"use client";

import { useCallback, useRef, useState } from "react";
import { looksLikeDriveLink } from "@/hooks/use-drive-link";
import type { DriveFile } from "@/hooks/use-drive-link";

/** `offline`: checked without the internet; taken as it is and downloaded once the computer is back online. */
export type DriveLinkState = { key: number; url: string; files: DriveFile[] | null; checking: boolean; error: string | null; offline?: boolean };

let next = 1;
const fresh = (): DriveLinkState => ({ key: next++, url: "", files: null, checking: false, error: null });

/**
 * Several Google Drive links for one recording (its parts shared one by one), each checked on the server; their files
 * are joined in the order of the links.
 */
export function useDriveLinks() {
  const [links, setLinks] = useState<DriveLinkState[]>(() => [fresh()]);
  const patch = (key: number, p: Partial<DriveLinkState>) => setLinks((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const check = useCallback(async (key: number, url: string) => {
    patch(key, { url, files: null, error: null, offline: false });
    if (!url.trim()) return;
    patch(key, { checking: true });
    try {
      const res = await fetch("/api/drive", { method: "POST", body: JSON.stringify({ url: url.trim() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      patch(key, { files: body.files, offline: !!body.offline, checking: false });
    } catch (err) {
      patch(key, { error: (err as Error).message, checking: false });
    }
  }, []);

  // Checked by itself a moment after the link is typed or pasted (no button to press).
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const setUrl = useCallback(
    (key: number, url: string) => {
      patch(key, { url, files: null, error: null, offline: false });
      clearTimeout(timers.current.get(key));
      if (looksLikeDriveLink(url)) timers.current.set(key, setTimeout(() => void check(key, url), 400));
    },
    [check],
  );

  const add = useCallback(() => setLinks((ls) => [...ls, fresh()]), []);
  const remove = useCallback((key: number) => setLinks((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [fresh()])), []);
  const clear = useCallback(() => setLinks([fresh()]), []);

  const filled = links.filter((l) => l.url.trim());
  const ready = filled.length > 0 && filled.every((l) => l.files?.length || (l.offline && l.files));
  const urls = ready ? filled.map((l) => l.url.trim()) : [];
  return { links, setUrl, check, add, remove, clear, ready, urls, any: filled.length > 0, checking: links.some((l) => l.checking), offline: filled.some((l) => l.offline) };
}
