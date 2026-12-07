/** What an edit makes, chosen first on New edit. Safe for the browser. */
export type EditKind = "long" | "short" | "myth-fact" | "bg-cut" | "testimonial";

export type EditKindInfo = {
  id: EditKind;
  label: string;
  description: string;
  /** The film's shape; null: taken from the recording (portrait → Short, landscape → long). */
  format: "short" | "long" | null;
  /** False while the type's own look is not built yet: the film uses the standard look of its format. */
  template: boolean;
};

export const EDIT_KINDS: EditKindInfo[] = [
  {
    id: "long",
    label: "Long video",
    description: "16:9 doctor explainer: name plate, subtitles, b-roll, title card, end screen.",
    format: "long",
    template: true,
  },
  {
    id: "short",
    label: "Short",
    description: "9:16 doctor explainer: two-line heading, name plate, b-roll, end card.",
    format: "short",
    template: true,
  },
  {
    id: "myth-fact",
    label: "Myth vs Fact",
    description: "9:16 Short: doctor intro card, “Myth or Fact” title, question cards, doctor's answer with subtitles.",
    format: "short",
    template: true,
  },
  {
    id: "bg-cut",
    label: "BG cut",
    description: "9:16 Short: the doctor cut out of the room with b-roll behind, word-by-word captions, green name strip, poster first.",
    format: "short",
    template: true,
  },
  {
    id: "testimonial",
    label: "Patient testimonial",
    description: "Patient's story (#VoicesOfRecovery): name strip, simple subtitles, testimonial end card.",
    format: null,
    template: false,
  },
];

export const editKind = (id: string | null | undefined): EditKindInfo | null => EDIT_KINDS.find((k) => k.id === id) ?? null;
export const isEditKind = (v: unknown): v is EditKind => typeof v === "string" && EDIT_KINDS.some((k) => k.id === v);
