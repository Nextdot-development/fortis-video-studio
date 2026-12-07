"use client";

import { useCallback, useRef, useState } from "react";
import { uploadFile, type Uploaded, type UploadKind } from "@/lib/client/upload";

export type UploadItem = {
  key: string;
  name: string;
  size: number;
  progress: number;
  result: Uploaded | null;
  error: string | null;
  /** Object URL of a photo, for a thumbnail. */
  preview: string | null;
};

/** A list of files that start uploading as soon as they are added. Order matters (recording parts). */
export function useFileUploads(kind: UploadKind = "file") {
  const [items, setItems] = useState<UploadItem[]>([]);
  const aborts = useRef(new Map<string, AbortController>());

  const patch = (key: string, p: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const add = useCallback((files: File[], replace = false) => {
    if (replace) {
      aborts.current.forEach((a) => a.abort());
      aborts.current.clear();
    }
    const fresh = files.map((f) => ({ file: f, item: { key: crypto.randomUUID(), name: f.name, size: f.size, progress: 0, result: null, error: null, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null } }));
    setItems((list) => [...(replace ? [] : list), ...fresh.map((f) => f.item)]);
    for (const { file, item } of fresh) {
      const ctrl = new AbortController();
      aborts.current.set(item.key, ctrl);
      uploadFile(file, (progress) => patch(item.key, { progress }), ctrl.signal, kind)
        .then((result) => patch(item.key, { result, progress: 1 }))
        .catch((err: Error) => patch(item.key, { error: err.message }))
        .finally(() => aborts.current.delete(item.key));
    }
  }, [kind]);

  const remove = useCallback((key: string) => {
    aborts.current.get(key)?.abort();
    setItems((list) => {
      const gone = list.find((i) => i.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((i) => i.key !== key);
    });
  }, []);

  const move = useCallback((key: string, by: -1 | 1) => {
    setItems((list) => {
      const i = list.findIndex((x) => x.key === key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }, []);

  const busy = items.some((i) => !i.result && !i.error);
  const ready = items.length > 0 && items.every((i) => i.result);
  return { items, add, remove, move, busy, ready };
}
