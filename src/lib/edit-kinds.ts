/** What an edit makes, chosen first on New edit. Safe for the browser. */
export type EditKind = "long" | "short" | "ask-expert" | "myth-fact" | "bg-cut" | "testimonial" | "testimonial-doctor" | "testimonial-long" | "testimonial-doctor-long" | "guard-honour";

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
    id: "ask-expert",
    label: "Ask the Expert",
    description: "9:16 Short: a voice asks the question while the doctor listens, then the doctor answers. Two-line heading, name plate, b-roll, end card.",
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
    description: "9:16 Short: the doctor cut out of the room with b-roll behind, word-by-word captions, name plate, poster first.",
    format: "short",
    template: true,
  },
  {
    id: "testimonial",
    label: "Patient testimonial · patient speaks",
    description: "9:16 Short: the patient tells their story, face blurred and name never shown, subtitles of what they say, #VoicesOfRecovery end card.",
    format: "short",
    template: true,
  },
  {
    id: "testimonial-doctor",
    label: "Patient testimonial · doctor tells",
    description: "9:16 Short: the doctor tells a patient's case. Name plate, on-screen text, b-roll, optional “Stay tuned for Part 2”.",
    format: "short",
    template: true,
  },
  {
    id: "testimonial-long",
    label: "Long patient testimonial · patient speaks",
    description: "16:9: the patient tells their story, subtitles a phrase at a time, their card (name only if they agreed), face blurred unless they agreed, #VoicesOfRecovery end card.",
    format: "long",
    template: true,
  },
  {
    id: "testimonial-doctor-long",
    label: "Long patient testimonial · doctor tells",
    description: "16:9: the doctor tells a patient's case. Hexagon name plate, title card, full-sentence subtitles, b-roll, end screen.",
    format: "long",
    template: true,
  },
  {
    id: "guard-honour",
    label: "Guard of Honour",
    description: "16:9 tribute to an organ donor: the ceremony's clips dissolving into one another, lines of tribute, music only, end screen.",
    format: "long",
    template: true,
  },
];

/** Guard of Honour: no one speaks, so there is no transcript, name plate, cuts by word or b-roll. */
export const isGuard = (kind: string | null | undefined) => kind === "guard-honour";

/** The patient testimonial types, shown together under "Patient testimonial" in menus, each by its short name there. */
export const TESTIMONIAL_KINDS: { id: EditKind; short: string }[] = [
  { id: "testimonial", short: "Short · patient speaks" },
  { id: "testimonial-doctor", short: "Short · doctor tells" },
  { id: "testimonial-long", short: "Long · patient speaks" },
  { id: "testimonial-doctor-long", short: "Long · doctor tells" },
];
export const isTestimonial = (kind: string | null | undefined) => TESTIMONIAL_KINDS.some((k) => k.id === kind);

/** Patient testimonials where the patient speaks (Short and long): the patient's name and face are kept private. */
export const isPatientSpeaks = (kind: string | null | undefined) => kind === "testimonial" || kind === "testimonial-long";
/** Patient testimonials told by the doctor (Short and long): b-roll is shown as it is, unless its "Blur faces" switch is on. */
/** The normal Short's on-screen text (look, colours, each text in one shot): the Short, and the short testimonial told by the doctor. */
export const hasShortText = (kind: string | null | undefined) => !kind || kind === "short" || kind === "ask-expert" || kind === "testimonial-doctor";
/** Ask the Expert: a Short that opens on its question, read by an uploaded voice (render/ask-expert.ts). */
export const isAskExpert = (kind: string | null | undefined) => kind === "ask-expert";
export const isDoctorTells = (kind: string | null | undefined) => kind === "testimonial-doctor" || kind === "testimonial-doctor-long";

export const editKind = (id: string | null | undefined): EditKindInfo | null => EDIT_KINDS.find((k) => k.id === id) ?? null;
export const isEditKind = (v: unknown): v is EditKind => typeof v === "string" && EDIT_KINDS.some((k) => k.id === v);
