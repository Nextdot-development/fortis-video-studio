import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import opentype from "opentype.js";
import { STORAGE_DIR } from "@/lib/storage";

/** Which font each piece of text uses. The first file found wins, so a brand font dropped into
 *  storage/brand/fonts (e.g. Paralucent) replaces the stand-in without code changes. */
export const FONT_ROLES = {
  shortText: ["Paralucent-Bold", "ParalucentBold", "Paralucent Bold", "Poppins-ExtraBold"],
  shortDetails: ["Paralucent-Medium", "Paralucent-Bold", "Poppins-Medium"],
  longText: ["Poppins-Regular"],
  longDetails: ["Poppins-Regular"],
  plateName: ["BebasNeue-Regular"],
  titleCard: ["BebasNeue-Regular"],
  // Myth vs Fact (measured on the sample): doctor's name, designation pill and details, question, subtitles.
  mythName: ["Poppins-SemiBold"],
  mythPill: ["Poppins-Medium"],
  mythDetails: ["Poppins-SemiBold"],
  mythQuestion: ["Poppins-Bold"],
  mythCaption: ["Poppins-Medium"],
  // BG cut (its own sample, never mixed with the others): word-by-word captions in Times New Roman, the word being
  // said large in Bold, the rest small in Regular; the name strip in a bold geometric sans.
  bgCutWord: ["timesbd"],
  bgCutText: ["times"],
  bgCutName: ["Poppins-Bold"],
  bgCutDetails: ["Poppins-SemiBold"],
} as const;

export type FontRole = keyof typeof FONT_ROLES;

const DIRS = [
  path.join(STORAGE_DIR, "brand", "fonts"),
  path.join(/* turbopackIgnore: true */ process.cwd(), "public", "brand", "fonts"),
  // Windows' own fonts (Times New Roman for BG cut), read where they are installed, not copied into the project.
  ...(process.env.WINDIR ? [path.join(process.env.WINDIR, "Fonts")] : []),
];
const cache = new Map<string, { font: opentype.Font; file: string }>();

/** After a font is added on the Brand page. */
export const clearFontCache = () => cache.clear();

export function fontFor(role: FontRole): { font: opentype.Font; file: string } {
  const hit = cache.get(role);
  if (hit) return hit;
  for (const name of FONT_ROLES[role]) {
    for (const dir of DIRS) {
      for (const ext of [".ttf", ".otf"]) {
        const file = path.join(dir, name + ext);
        if (!existsSync(file)) continue;
        const buf = readFileSync(file);
        const entry = { font: opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)), file };
        cache.set(role, entry);
        return entry;
      }
    }
  }
  throw new Error(`Font missing for ${role}: add ${FONT_ROLES[role][0]}.ttf to storage/brand/fonts`);
}
