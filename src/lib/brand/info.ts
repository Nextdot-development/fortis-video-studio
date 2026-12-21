import path from "node:path";
import { FONT_ROLES, fontFor, type FontRole } from "@/lib/render/fonts";
import { LONG_SUBTITLE, SHORT_TEXT, TITLE_CARD } from "@/lib/render/layouts";
import { GEOM } from "@/lib/render/plate";
import { refreshHospitals } from "./hospitals-store";
import { manifest } from "./assets";
import { brandFonts, brandSlots, hospitalUse } from "./manage";

const ROLE_LABELS: Record<FontRole, string> = {
  shortText: "Shorts on-screen text",
  shortDetails: "Shorts name-plate details",
  longText: "Long-video subtitles",
  longDetails: "Long-video name-plate details",
  plateName: "Name on the plate",
  titleCard: "Title card headline",
  mythName: "Myth vs Fact: doctor's name",
  mythPill: "Myth vs Fact: designation",
  mythDetails: "Myth vs Fact: registration and hospital",
  mythQuestion: "Myth vs Fact: question card",
  mythCaption: "Myth vs Fact: subtitles",
  bgCutWord: "BG cut: word being said",
  bgCutText: "BG cut: caption words",
  testimonialText: "Patient testimonial: subtitles",
  doctorStoryPart: "Testimonial told by the doctor: “Stay tuned for Part 2”",
  testimonialLongText: "Long patient testimonial: subtitles",
  testimonialLongCard: "Long patient testimonial: patient's card",
  storyLongTitle: "Long testimonial told by the doctor: title",
  guardText: "Guard of Honour: lines of tribute",
};

export async function brandInfo() {
  const m = await manifest();
  const HOSPITALS = refreshHospitals();
  const fonts = (Object.keys(FONT_ROLES) as FontRole[]).map((role) => {
    const wanted = FONT_ROLES[role][0];
    try {
      const { file } = fontFor(role);
      const used = path.basename(file, path.extname(file));
      return { role, label: ROLE_LABELS[role], wanted, used, standIn: used !== wanted };
    } catch {
      return { role, label: ROLE_LABELS[role], wanted, used: null, standIn: true };
    }
  });
  return {
    hospitals: HOSPITALS.map((h) => ({ ...h, ...(m.hospitals[h.id] ?? null) })),
    /** Edits that use each hospital (a hospital in use cannot be removed). */
    hospitalUse: await hospitalUse(),
    /** Every single brand file: a hospital's logo and end screens, templates, the transition sound … */
    slots: await brandSlots(),
    /** Fonts added on the Brand page. */
    fontFiles: await brandFonts(),
    music: m.music,
    /** The tracks a film can use (the Sound tab offers these): background music, and those BG cut, Myth vs Fact and Guard of Honour have of their own. */
    musicChoices: [m.backgroundMusic, m.bgcutMusic, m.mythMusic, m.guardMusic].filter((t): t is NonNullable<typeof t> => !!t),
    titleTemplate: m.titleTemplate,
    plateHexagon: m.plateHexagon,
    fonts,
    colours: [
      { name: "Fortis green (plate, keywords)", value: GEOM.green },
      { name: "Shorts text", value: SHORT_TEXT.colors[0] },
      { name: "Shorts text, bold words", value: SHORT_TEXT.colors[1] },
      { name: "Subtitle keywords", value: LONG_SUBTITLE.keyword },
      { name: "Title card keyword", value: TITLE_CARD.red },
    ],
  };
}

export type BrandInfo = Awaited<ReturnType<typeof brandInfo>>;
