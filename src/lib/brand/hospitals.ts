/**
 * The hospitals films are made for. The list is kept with the brand files (storage/brand/hospitals.json, the Brand
 * page adds, renames and removes hospitals); these four are where it starts. Browser-safe: on the server the list is
 * read from the file (hospitals-store.ts refreshHospitals), in the browser it is fetched (hooks/use-hospitals.ts);
 * both put it in HOSPITALS, which every helper here reads.
 *
 * `aliases`: words that name the hospital in a planning document or a doctor's organisation (any of them, any case).
 * `logoOnEndScreen`: the end screen (Shorts and long) keeps the corner logo (Fortis | IHH Healthcare), as in the
 * Kalyan and Mulund Shorts samples; their end-screen files do not contain it.
 */
export type Hospital = { id: string; short: string; name: string; aliases: string[]; logoOnEndScreen: boolean };

export const DEFAULT_HOSPITALS: Hospital[] = [
  { id: "kalyan", short: "Kalyan", name: "Fortis Hospital, Kalyan", aliases: ["kalyan"], logoOnEndScreen: true },
  { id: "mulund", short: "Mulund", name: "Fortis Hospital, Mulund", aliases: ["mulund"], logoOnEndScreen: true },
  { id: "vashi", short: "Vashi", name: "Hiranandani Hospital, Vashi – A Fortis Network", aliases: ["hiranandani", "vashi"], logoOnEndScreen: false },
  { id: "raheja", short: "S.L. Raheja", name: "S.L. Raheja Hospital – A Fortis Associate", aliases: ["raheja"], logoOnEndScreen: false },
];

/** The hospitals now (changed in place, so every importer sees the current list). */
export const HOSPITALS: Hospital[] = DEFAULT_HOSPITALS.map((h) => ({ ...h, aliases: [...h.aliases] }));

const listeners = new Set<() => void>();

/** Puts a new list in place and tells whoever is listening (the browser's hospital pickers). */
export function setHospitals(list: Hospital[]) {
  HOSPITALS.splice(0, HOSPITALS.length, ...list);
  for (const l of listeners) l();
}

export function onHospitals(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export type HospitalId = string;

export const logoOnEndScreen = (id: string) => HOSPITALS.find((h) => h.id === id)?.logoOnEndScreen ?? false;

export function findHospital(text: string | null | undefined): HospitalId | null {
  if (!text) return null;
  const t = text.toLowerCase();
  return HOSPITALS.find((h) => h.aliases.some((a) => a.trim() && t.includes(a.trim().toLowerCase())))?.id ?? null;
}

/** Short words kept small inside a name ("Institute of Neurosciences"), not at its start. */
const SMALL = new Set(["of", "and", "the", "at", "in", "for", "on", "to"]);

/** A name typed all in capitals in normal capitals ("FORTIS HOSPITALS, MUMBAI" → "Fortis Hospitals, Mumbai"); "S.L." and numbers kept. */
export function unshout(text: string): string {
  if (/[a-z]/.test(text) || !/[A-Z]{2}/.test(text)) return text;
  let first = true;
  return text.replace(/[A-Za-z][A-Za-z'’]*(\.?)/g, (w, dot: string, at: number) => {
    const word = w.slice(0, w.length - dot.length);
    const before = text[at - 1];
    const keep = dot || before === "." || (word.length <= 2 && /^[A-Z]+$/.test(word) && text[at + w.length] === ".");
    const small = !first && SMALL.has(word.toLowerCase());
    first = false;
    if (keep) return w;
    return (small ? word.toLowerCase() : word[0] + word.slice(1).toLowerCase()) + dot;
  });
}

/**
 * The hospital line on screen (name plate, Myth vs Fact card), as the samples write it: one of the hospitals is always
 * given its own name from the Brand page ("Fortis Hospital, Kalyan", never "FORTIS HOSPITAL KALYAN" or "Fortis Kalyan");
 * any other line keeps its words, out of all capitals (the user, 2026-12-18).
 */
export function hospitalLine(text: string | null | undefined): string | null {
  const t = text?.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  const named = HOSPITALS.filter((h) => h.aliases.some((a) => a.trim() && lower.includes(a.trim().toLowerCase())));
  // Exactly one hospital named: its own name. Two ("Mulund & Kalyan"): the line as it is.
  if (named.length === 1) return named[0].name;
  return unshout(t);
}

export function hospitalName(id: string): string {
  return HOSPITALS.find((h) => h.id === id)?.name ?? id;
}

export function hospitalShortName(id: string): string {
  return HOSPITALS.find((h) => h.id === id)?.short ?? id;
}

/** A list read from a file or a request, kept to what a hospital needs; null if it is not one. */
export function readHospital(x: unknown): Hospital | null {
  if (!x || typeof x !== "object") return null;
  const h = x as Record<string, unknown>;
  const id = typeof h.id === "string" && /^[a-z0-9-]{1,40}$/.test(h.id) ? h.id : null;
  const name = typeof h.name === "string" ? h.name.trim().slice(0, 120) : "";
  if (!id || !name) return null;
  const short = typeof h.short === "string" && h.short.trim() ? h.short.trim().slice(0, 40) : name;
  const aliases = Array.isArray(h.aliases) ? h.aliases.filter((a): a is string => typeof a === "string" && !!a.trim()).map((a) => a.trim().slice(0, 40)) : [];
  return { id, name, short, aliases: aliases.length ? aliases : [short.toLowerCase()], logoOnEndScreen: h.logoOnEndScreen === true };
}

/** A new hospital's id from its short name: "Navi Mumbai" → "navi-mumbai" (made unique against `taken`). */
export function hospitalId(short: string, taken: string[]): string {
  const base = short.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "hospital";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}
