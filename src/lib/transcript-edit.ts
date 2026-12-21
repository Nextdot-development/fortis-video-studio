import type { Word } from "@/lib/media/transcribe";
import { subtitleLanguageOf, type SubtitleLanguage } from "@/lib/subtitle-language";

/**
 * Captions corrected by hand (BG cut): the edit keeps its own copy of the transcript in `settings.captions` once a
 * line is changed. Only the captions use it; tidying the speech (fillers, retakes) still goes by what was said.
 */
export const captionWordsOf = (settings: Record<string, unknown> | null | undefined, transcript: Word[] | null | undefined): Word[] | null => {
  // Subtitles are always English (2026-12-18, the user's rule). An edit whose subtitles were once set to Hindi or Marathi
  // keeps those corrected lines aside (captionStash) and uses its English ones.
  const own = subtitleLanguageOf(settings) === "en" ? settings?.captions : (settings?.captionStash as Record<string, unknown> | undefined)?.en;
  return Array.isArray(own) && own.every((w) => w && typeof w.text === "string" && typeof w.start === "number" && typeof w.end === "number")
    ? (own as Word[])
    : (transcript ?? null);
};

/**
 * Words `first` … `first + count − 1` replaced by `text` as typed: the new words share the old ones' time, each in
 * proportion to its length (the aligner then moves each start to where it is heard). Empty text takes the words out.
 */
export function replaceLine(words: Word[], first: number, count: number, text: string): Word[] {
  if (!Number.isInteger(first) || !Number.isInteger(count) || first < 0 || count < 1 || first + count > words.length) {
    throw new Error("That line is no longer in the transcript. Reload and try again.");
  }
  const from = words[first].start;
  const to = Math.max(words[first + count - 1].end, from + 0.05);
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const weight = tokens.map((t) => t.length + 1);
  const total = weight.reduce((a, b) => a + b, 0);
  let at = from;
  const fresh: Word[] = tokens.map((t, i) => {
    const end = i === tokens.length - 1 ? to : at + ((to - from) * weight[i]) / total;
    const w: Word = { text: t, start: round(at), end: round(end), ...(words[first].translated ? { translated: true } : {}), ...(words[first].lang ? { lang: words[first].lang } : {}) };
    at = end;
    return w;
  });
  return [...words.slice(0, first), ...fresh, ...words.slice(first + count)];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The settings with the subtitles in another language: each language keeps its own corrected lines (captionStash). */
export function withSubtitleLanguage(settings: Record<string, unknown>, language: SubtitleLanguage): Record<string, unknown> {
  const now = subtitleLanguageOf(settings);
  if (now === language) return settings;
  const { captions, captionStash, ...rest } = settings as { captions?: unknown; captionStash?: Partial<Record<SubtitleLanguage, unknown>> };
  const stash = { ...captionStash, ...(captions ? { [now]: captions } : {}) };
  const back = stash[language];
  delete stash[language];
  return { ...rest, subtitleLanguage: language, ...(back ? { captions: back } : {}), ...(Object.keys(stash).length ? { captionStash: stash } : {}) };
}
