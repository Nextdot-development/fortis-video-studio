/**
 * `logoOnEndScreen`: the end screen (Shorts and long) keeps the corner logo (Fortis | IHH Healthcare), as in the
 * Kalyan and Mulund Shorts samples; their end-screen files do not contain it.
 */
export const HOSPITALS = [
  { id: "kalyan", short: "Kalyan", name: "Fortis Hospital, Kalyan", match: /kalyan/i, logoOnEndScreen: true },
  { id: "mulund", short: "Mulund", name: "Fortis Hospital, Mulund", match: /mulund/i, logoOnEndScreen: true },
  { id: "vashi", short: "Vashi", name: "Hiranandani Hospital, Vashi – A Fortis Network", match: /hiranandani|vashi/i, logoOnEndScreen: false },
  { id: "raheja", short: "S.L. Raheja", name: "S.L. Raheja Hospital – A Fortis Associate", match: /raheja/i, logoOnEndScreen: false },
] as const;

export const logoOnEndScreen = (id: string) => HOSPITALS.find((h) => h.id === id)?.logoOnEndScreen ?? false;

export type HospitalId = (typeof HOSPITALS)[number]["id"];

export function findHospital(text: string | null | undefined): HospitalId | null {
  if (!text) return null;
  return HOSPITALS.find((h) => h.match.test(text))?.id ?? null;
}

export function hospitalName(id: string): string {
  return HOSPITALS.find((h) => h.id === id)?.name ?? id;
}

export function hospitalShortName(id: string): string {
  return HOSPITALS.find((h) => h.id === id)?.short ?? id;
}
