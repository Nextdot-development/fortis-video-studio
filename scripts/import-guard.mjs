// Guard of Honour music: copied from fortis_assests/Guard of honour into storage/brand/music and added to manifest.json.
// Run on its own (node scripts/import-guard.mjs) or from import-brand.mjs.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function importGuardMusic(src, out) {
  const file = path.join(src, "Guard of honour", "guard_of_honour_music.m4a");
  if (!existsSync(file)) return null;
  await mkdir(path.join(out, "music"), { recursive: true });
  await copyFile(file, path.join(out, "music", "guard_bgmusic.m4a"));
  return { file: "music/guard_bgmusic.m4a", name: "Guard of Honour music", duration: 115.8 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const OUT = path.resolve(process.env.STORAGE_DIR ?? "storage", "brand");
  const file = path.join(OUT, "manifest.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  manifest.guardMusic = await importGuardMusic(path.resolve(process.argv[2] ?? "fortis_assests"), OUT);
  await writeFile(file, JSON.stringify(manifest, null, 2));
  console.log(manifest.guardMusic ? "Guard of Honour music added." : "No Guard of Honour music found.");
}
