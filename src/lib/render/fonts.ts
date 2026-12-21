import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import opentype from "opentype.js";
import { STORAGE_DIR } from "@/lib/storage";

/** Which font each piece of text uses. The first file found wins, so a brand font dropped into
 *  storage/brand/fonts (e.g. Paralucent) replaces the stand-in without code changes. */
export const FONT_ROLES = {
  shortText: ["Paralucent-Bold", "ParalucentBold", "Paralucent Bold", "Poppins-ExtraBold"],
  shortDetails: ["Paralucent-Medium", "Paralucent-Bold", "Poppins-Medium"],
  longText: ["Poppins-Medium"],
  longDetails: ["Poppins-Regular"],
  plateName: ["BebasNeue-Regular"],
  // Long title card ("Centre OST"): Poppins Bold as written, as the editors' reference (2026-12-14).
  titleCard: ["Poppins-Bold"],
  // Myth vs Fact (measured on the sample): doctor's name, designation pill and details, question, subtitles.
  mythName: ["Poppins-Bold"],
  mythPill: ["Poppins-Medium"],
  mythDetails: ["Poppins-Bold", "Poppins-SemiBold"],
  mythQuestion: ["Poppins-Bold"],
  mythCaption: ["Poppins-Medium"],
  // BG cut (its own sample, never mixed with the others): word-by-word captions, the key word large in Georgia Bold
  // (the sample's heavy serif), the rest small in Times New Roman.
  bgCutWord: ["georgiab"],
  bgCutText: ["times"],
  // Patient testimonial (its sample): subtitles in Montserrat Bold.
  testimonialText: ["Montserrat-Bold"],
  // Patient testimonial told by the doctor (its sample): on-screen text in a heavy geometric sans (the nearest brand
  // font, Poppins Bold; the sample's own font is not one we have), the "Stay tuned for Part 2" card in Bebas Neue.
  doctorStoryPart: ["BebasNeue-Regular"],
  // Long patient testimonial (its sample): subtitles in Poppins Regular; the patient's card in Calibri (Windows' own,
  // read from the Windows fonts folder).
  testimonialLongText: ["Poppins-Regular"],
  testimonialLongCard: ["calibri", "Calibri", "Poppins-Regular"],
  // Long testimonial told by the doctor: subtitles as in long videos (longText); the title in Montserrat SemiBold,
  // spaced out (its sample).
  storyLongTitle: ["Montserrat-SemiBold"],
  // Guard of Honour (its sample): the lines of tribute.
  guardText: ["Poppins-Regular"],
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

const WEIGHTS: [number, string][] = [[400, "Poppins-Regular"], [500, "Poppins-Medium"], [600, "Poppins-SemiBold"], [700, "Poppins-Bold"], [800, "Poppins-ExtraBold"]];

/** The Poppins nearest a weight: it has the Hindi and Marathi letters the other fonts lack (devanagari.ts). */
export function devanagariFontFile(weight: number): string {
  for (const [, name] of [...WEIGHTS].sort((a, b) => Math.abs(a[0] - weight) - Math.abs(b[0] - weight)))
    for (const dir of DIRS) {
      const file = path.join(dir, `${name}.ttf`);
      if (existsSync(file)) return file;
    }
  throw new Error("Poppins is missing (public/brand/fonts): Hindi and Marathi subtitles need it.");
}
