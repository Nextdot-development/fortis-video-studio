/**
 * The language of subtitles made from what is said (2026-12-16). English by default, translated when the doctor speaks
 * Hindi; Hindi or Marathi as spoken when chosen for the edit (settings.subtitleLanguage). Safe in the browser.
 */
export type SubtitleLanguage = "en" | "hi" | "mr";
/** The languages written in their own script, as spoken. */
export type NativeLanguage = Exclude<SubtitleLanguage, "en">;

export const SUBTITLE_LANGUAGES: { id: SubtitleLanguage; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "Hindi (हिन्दी)" },
  { id: "mr", label: "Marathi (मराठी)" },
];
/**
 * The language a transcript was spoken in, when it was translated into English (2026-12-18: subtitles are always
 * English; the words as spoken are shown beside them). Null for English.
 */
export function spokenLanguageOf(words: { translated?: boolean; from?: NativeLanguage }[] | null | undefined): NativeLanguage | null {
  // Mostly translated: a few Hinglish sentences in an English talk do not make it a Hindi talk.
  const t = words?.filter((x) => x.translated) ?? [];
  if (!words?.length || t.length * 2 < words.length) return null;
  return t[0].from ?? "hi";
}

export const languageName = (l: SubtitleLanguage) => (l === "hi" ? "Hindi" : l === "mr" ? "Marathi" : "English");

export const isSubtitleLanguage = (v: unknown): v is SubtitleLanguage => v === "en" || v === "hi" || v === "mr";
export const subtitleLanguageOf = (settings: unknown): SubtitleLanguage => {
  const l = (settings as { subtitleLanguage?: unknown } | null)?.subtitleLanguage;
  return isSubtitleLanguage(l) ? l : "en";
};

/** Letters of Hindi and Marathi (Devanagari), its full stop (।) included. */
export const DEVANAGARI = /[\u0900-\u097F]/;
/** How many letters a reader sees: vowel signs and joined consonants sit on the letter before. */
export const visibleLength = (text: string) => Array.from(text.replace(/\u094D./gu, "").replace(/\p{M}|\u200C|\u200D/gu, "")).length;
