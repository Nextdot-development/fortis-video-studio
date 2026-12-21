export type Uploaded = { upload: string; name: string };
export type UploadKind = "recording" | "broll" | "thumbnail" | "logo" | "end-screen" | "font" | "file" | "canva";

const RETRIES = 5;
/** Waits between attempts at one chunk; long enough to ride out a server restart. */
const BACKOFF_MS = [1000, 3000, 6000, 10000, 15000];

class ChunkError extends Error {
  constructor(message: string, readonly status: number, readonly received?: number) {
    super(message);
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Upload cancelled", "AbortError"));
    }, { once: true });
  });

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChunkError(body.error ?? `Upload failed (${res.status})`, res.status, body.received);
  return body as T;
}

/** Sends one chunk with XHR (fetch cannot report upload progress); resolves with the server's byte count. */
function putChunk(id: string, offset: number, blob: Blob, onLoaded: (n: number) => void, signal?: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/uploads/${id}?offset=${offset}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => onLoaded(e.loaded);
    xhr.onload = () => {
      const body = JSON.parse(xhr.responseText || "{}");
      if (xhr.status >= 200 && xhr.status < 300) resolve(body.received);
      else reject(new ChunkError(body.error ?? `Upload failed (${xhr.status})`, xhr.status, body.received));
    };
    xhr.onerror = () => reject(new ChunkError("Connection lost", 0));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

/**
 * Uploads a file of any size in chunks, reporting one progress value (0..1) for the whole file.
 * A dropped connection or a server restart continues from the last byte the server has.
 */
export async function uploadFile(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal, kind: UploadKind = "file"): Promise<Uploaded> {
  const start = await json<{ uploadId: string; chunkSize: number; received: number }>(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: file.name, size: file.size, mime: file.type, kind }),
      signal,
    }),
  );
  const id = start.uploadId;
  const status = async () => (await json<{ received: number }>(await fetch(`/api/uploads/${id}`, { signal }))).received;
  let received = start.received;
  let attempts = 0;
  try {
    while (received < file.size) {
      const end = Math.min(file.size, received + start.chunkSize);
      try {
        const base = received;
        received = await putChunk(id, base, file.slice(base, end), (n) => onProgress(Math.min(1, (base + n) / file.size)), signal);
        attempts = 0;
      } catch (err) {
        if ((err as Error).name === "AbortError") throw err;
        const e = err as ChunkError;
        if (e.status === 404 || e.status === 413 || e.status === 415) throw e;
        if (e.status === 409 && e.received !== undefined) {
          received = e.received;
          continue;
        }
        if (++attempts > RETRIES) throw new Error("The upload keeps failing. Check the connection and try again.");
        await sleep(BACKOFF_MS[attempts - 1], signal);
        received = await status().catch(() => received);
      }
      onProgress(received / file.size);
    }
    return await json<Uploaded>(await fetch(`/api/uploads/${id}/complete`, { method: "POST", signal }));
  } catch (err) {
    if ((err as Error).name === "AbortError") void fetch(`/api/uploads/${id}`, { method: "DELETE" }).catch(() => {});
    throw err;
  }
}

export const formatBytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
