// Patient testimonial end cards (#VoicesOfRecovery): copied from fortis_assests into storage/brand/end-screens/ and
// added to manifest.json. Run on its own (node scripts/import-testimonial.mjs) or from import-brand.mjs.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Where the cards are: the folder the editors keep them in (2026-12-10), else the older Drive download. */
const DIRS = ["patient-testimonial-endscreen", "drive-download-20261012T070657Z-1-001/Patient testimonials endscreens"];
/** Only these hospitals have a testimonial end card (vertical and horizontal); the others use their usual end screen. */
const CARDS = {
  mulund: { short: "Mulund_Short_Endscreen", long: "Mulund_Long_Endscreen" },
  vashi: { short: "Vashi_Short_Endscreen", long: "Vashi_Long_Endscreen" },
};
const EXTS = [".png", ".jpg", ".jpeg"];

/** The card file, in the first folder that has it, whatever its picture format. */
function find(src, name) {
  for (const dir of DIRS) for (const ext of EXTS) {
    const file = path.join(src, dir, name + ext);
    if (existsSync(file)) return file;
  }
  return null;
}

export async function importTestimonial(src, out) {
  await mkdir(path.join(out, "end-screens"), { recursive: true });
  const cards = {};
  for (const [id, files] of Object.entries(CARDS)) {
    cards[id] = {};
    for (const [format, name] of Object.entries(files)) {
      const from = find(src, name);
      if (!from) continue;
      const dest = `end-screens/${id}-testimonial-${format}${path.extname(from).toLowerCase()}`;
      await copyFile(from, path.join(out, dest));
      cards[id][format] = dest;
    }
  }
  return cards;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const SRC = path.resolve(process.argv[2] ?? "fortis_assests");
  const OUT = path.resolve(process.env.STORAGE_DIR ?? "storage", "brand");
  const file = path.join(OUT, "manifest.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  manifest.testimonialEnd = await importTestimonial(SRC, OUT);
  await writeFile(file, JSON.stringify(manifest, null, 2));
  console.log(`Testimonial end cards copied for ${Object.keys(manifest.testimonialEnd).join(", ")}.`);
}
