/** Long patient testimonial: what the editor sets about the patient. Safe for the browser. */

/**
 * Per edit (settings.patient): whether the patient agreed to be seen and named (`show`; off by default: name hidden,
 * face blurred), where they are from and the doctor who treated them (both for the long card).
 */
export type PatientSettings = { show: boolean; from: string; doctor: string };
export function patientSettings(settings: Record<string, unknown> | null | undefined): PatientSettings {
  const p = (settings?.patient ?? {}) as Partial<PatientSettings>;
  return { show: p.show === true, from: typeof p.from === "string" ? p.from.trim() : "", doctor: typeof p.doctor === "string" ? p.doctor.trim() : "" };
}

/** The card's lines: the name only when the patient may be named; "From …" and "Treated by Dr …" when given. */
export function patientCardLines(name: string | null, p: PatientSettings): { name: string | null; lines: string[] } {
  const doctor = p.doctor ? (/^dr\.?\s/i.test(p.doctor) ? p.doctor.replace(/^dr\.?\s+/i, "Dr ") : `Dr ${p.doctor}`) : "";
  const from = p.from.replace(/^from\s+/i, "");
  return {
    name: p.show && name?.trim() ? name.trim() : null,
    lines: [from ? `From ${from}` : "", doctor ? `Treated by ${doctor}` : ""].filter(Boolean),
  };
}
