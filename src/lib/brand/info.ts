import path from "node:path";
import { FONT_ROLES, fontFor, type FontRole } from "@/lib/render/fonts";
import { LONG_SUBTITLE, SHORT_TEXT, TITLE_CARD } from "@/lib/render/layouts";
import { GEOM } from "@/lib/render/plate";
import { HOSPITALS } from "./hospitals";
import { manifest } from "./assets";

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
  bgCutName: "BG cut: name strip",
  bgCutDetails: "BG cut: name strip details",
};

export async function brandInfo() {
  const m = await manifest();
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
    hospitals: HOSPITALS.map((h) => ({ id: h.id, name: h.name, ...(m.hospitals[h.id] ?? null) })),
    music: m.music,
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
