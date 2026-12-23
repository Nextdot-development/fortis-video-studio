import { appendFile, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { dir } from "@/lib/storage";

/**
 * Which file each kept cut-out or face mask was made from (the user, 2026-12-22: deleting an edit deletes everything
 * stored for it). The caches are named by a hash, so each gets a note, `<hash>.owner`, listing its source files (the
 * raw recording, a b-roll). When a source goes, the caches made from it go too, unless another source still uses them.
 */
const AREAS = ["mattes", "faces"] as const;

const base = (file: string) => path.basename(file).replace(/(-fg)?(\.part)?\.(mkv|mp4|png|none)$/, "");
const norm = (p: string) => path.resolve(p).toLowerCase();

/** Notes that `file` (a cache) was made from `owner`. Cheap; called on every use, so older caches get their note too. */
export async function ownedBy(file: string, owner: string | null | undefined): Promise<void> {
  if (!owner) return;
  const note = path.join(path.dirname(file), `${base(file)}.owner`);
  const have = (await readFile(note, "utf8").catch(() => "")).split("\n");
  if (!have.includes(norm(owner))) await appendFile(note, `${norm(owner)}\n`).catch(() => {});
}

/** Deletes the caches made from `owner` alone; for those another source shares, only `owner` is struck off. */
export async function dropCachesOf(owner: string | null | undefined): Promise<number> {
  if (!owner) return 0;
  const me = norm(owner);
  let dropped = 0;
  for (const area of AREAS) {
    const folder = path.join(await dir("tmp"), area);
    const names = await readdir(folder).catch(() => [] as string[]);
    for (const n of names.filter((x) => x.endsWith(".owner"))) {
      const note = path.join(folder, n);
      const owners = (await readFile(note, "utf8").catch(() => "")).split("\n").filter(Boolean);
      if (!owners.includes(me)) continue;
      const rest = owners.filter((o) => o !== me);
      if (rest.length) {
        await writeFile(note, rest.map((o) => `${o}\n`).join(""));
        continue;
      }
      const b = n.slice(0, -".owner".length);
      for (const f of names.filter((x) => x.startsWith(b) && /^[.-]/.test(x.slice(b.length)))) await rm(path.join(folder, f), { force: true, recursive: true });
      dropped++;
    }
  }
  return dropped;
}
