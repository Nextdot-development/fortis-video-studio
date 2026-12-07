import { createWriteStream } from "node:fs";
import { rename, unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { driveId } from "@/lib/plan/google";

export type DriveFile = { id: string; name: string };

const UA = { "User-Agent": "Mozilla/5.0 (VideoStudio)" };

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** Parses Drive's public folder view into its entries, in name order; `folder` marks a subfolder. */
export function parseFolderListing(html: string): (DriveFile & { folder?: true })[] {
  const files: (DriveFile & { folder?: true })[] = [];
  const re = /id="entry-([\w-]+)"([\s\S]*?)flip-entry-title">([^<]*)</g;
  for (let m: RegExpExecArray | null; (m = re.exec(html)); ) {
    const folder = /href="[^"]*\/folders\/[\w-]+/.test(m[2]);
    files.push({ id: m[1], name: decode(m[3]).trim(), ...(folder ? { folder: true as const } : {}) });
  }
  return files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

async function listFolder(id: string) {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${id}`, { headers: UA });
  if (!res.ok) throw new Error("Could not open the Drive folder. Share it as “Anyone with the link can view”.");
  return parseFolderListing(await res.text());
}

/**
 * Files behind a Drive link: the file itself, or every file in a shared folder. Subfolders are never returned as
 * files; with `deep`, the files inside them are (two levels down), named "Subfolder / file" so a folder named after
 * a slide ("Slide 2") still says which slide its clip is for.
 */
export async function resolveDriveLink(link: string, opts: { deep?: boolean } = {}): Promise<DriveFile[]> {
  const ref = driveId(link);
  if (!ref) throw new Error("Not a Google Drive link.");
  if (!ref.folder) return [{ id: ref.id, name: "" }];
  const files: DriveFile[] = [];
  const walk = async (id: string, prefix: string, depth: number) => {
    for (const f of await listFolder(id)) {
      if (!f.folder) files.push({ id: f.id, name: `${prefix}${f.name}` });
      else if (opts.deep && depth < 2) await walk(f.id, `${prefix}${f.name} / `, depth + 1);
    }
  };
  await walk(ref.id, "", 0);
  if (!files.length) throw new Error("The Drive folder is empty or not shared publicly.");
  return files;
}

/** Streams a public Drive file to `dest`, reporting bytes received. Returns the file name Drive gives. */
export async function downloadDriveFile(
  id: string,
  dest: string,
  onProgress?: (received: number, total: number | null) => void,
  signal?: AbortSignal,
): Promise<{ name: string; size: number }> {
  const url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  const res = await fetch(url, { headers: UA, redirect: "follow", signal });
  if (!res.ok || !res.body) throw new Error(`Drive download failed (${res.status}).`);
  if ((res.headers.get("content-type") ?? "").includes("text/html")) {
    throw new Error("Drive did not send the file. Share it as “Anyone with the link can view”.");
  }
  const total = Number(res.headers.get("content-length")) || null;
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? id;
  let received = 0;
  let last = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      received += chunk.byteLength;
      if (onProgress && Date.now() - last > 500) {
        last = Date.now();
        onProgress(received, total);
      }
      ctrl.enqueue(chunk);
    },
  });
  const part = `${dest}.part`;
  try {
    await pipeline(Readable.fromWeb(res.body.pipeThrough(counter) as never), createWriteStream(part));
    await rename(part, dest);
  } catch (err) {
    await unlink(part).catch(() => {});
    throw err;
  }
  onProgress?.(received, total ?? received);
  return { name: decodeURIComponent(name), size: received };
}
