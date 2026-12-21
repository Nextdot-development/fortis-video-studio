import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "storage"));

export type Area = "uploads" | "partial" | "recordings" | "recording-parts" | "broll" | "films" | "thumbnails" | "voice" | "myth" | "tmp";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (id: string) => UUID.test(id);

/** State file and data file of an unfinished upload. Throws unless `id` is a UUID. */
export async function partialPaths(id: string): Promise<{ state: string; data: string }> {
  if (!isUuid(id)) throw new Error("Unknown upload");
  const d = await dir("partial");
  return { state: path.join(d, `${id}.json`), data: path.join(d, `${id}.part`) };
}

export async function dir(area: Area): Promise<string> {
  const d = path.join(STORAGE_DIR, area);
  await mkdir(d, { recursive: true });
  return d;
}

/** A new unique path in an area, keeping the original extension. */
export async function newPath(area: Area, originalName = ""): Promise<string> {
  const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 8);
  return path.join(await dir(area), `${randomUUID()}${ext}`);
}

/** Only paths inside the storage folder may be read or deleted through the app. */
export function insideStorage(p: string): boolean {
  const rel = path.relative(STORAGE_DIR, path.resolve(p));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}
