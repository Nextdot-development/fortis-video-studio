import type { Speaker } from "@/lib/plan/types";
import { doctorNamed, type Doctor } from "./doctor-match";
import { hospitalName, type HospitalId } from "./hospitals";

/**
 * The name plate filled from the Doctors list (2026-12-21, the user's rule): from the doctor, from the registration
 * number, or with the hospital chosen first, whose doctors are then the ones offered. Safe in the browser.
 */

const bare = (s: string) => s.toLowerCase().replace(/^dr\.?\s*/, "").replace(/\s+/g, " ").trim();
/** A registration number without its spaces, dashes and slashes ("2016/08/2356"). */
const digits = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const atFirst = (doctors: Doctor[], hospital: string | null) => {
  const here = doctors.filter((d) => d.hospital === hospital);
  return hospital && here.length ? here : doctors;
};

/**
 * The doctors offered in the name box: all of them, or the chosen hospital's. Names starting with what is typed first,
 * then names containing it, then designations. Typed and not at that hospital: the others that match.
 */
export function doctorsByName(doctors: Doctor[], typed: string, hospital: string | null): Doctor[] {
  const q = bare(typed);
  if (!q) return atFirst(doctors, hospital);
  const search = (all: Doctor[]) => {
    const starts = all.filter((d) => bare(d.name).startsWith(q) || bare(d.name).split(" ").some((w) => w.startsWith(q)));
    return [...starts, ...all.filter((d) => !starts.includes(d) && (bare(d.name).includes(q) || d.designation.toLowerCase().includes(q)))];
  };
  const here = hospital ? search(doctors.filter((d) => d.hospital === hospital)) : [];
  return here.length ? here : search(doctors);
}

/** The doctors offered in the registration number box: those whose number starts with what is typed. */
export function doctorsByRegNo(doctors: Doctor[], typed: string, hospital: string | null): Doctor[] {
  const q = digits(typed);
  return q ? atFirst(doctors.filter((d) => digits(d.regNo).startsWith(q)), hospital) : [];
}

/** The doctor with this whole number; null when none, or when listed at two hospitals and neither is the chosen one. */
export function doctorWithRegNo(doctors: Doctor[], typed: string, hospital: string | null): Doctor | null {
  const q = digits(typed);
  const found = q ? doctors.filter((d) => digits(d.regNo) === q) : [];
  return found.length <= 1 ? (found[0] ?? null) : (found.find((d) => d.hospital === hospital) ?? null);
}

const lineOf = (d: Doctor) => d.organisation || (d.hospital ? hospitalName(d.hospital) : null);

/** Everything from this doctor. Another doctor's designation or number is never left behind. */
export function filledFrom(s: Speaker, d: Doctor): Speaker {
  const same = s.name === d.name;
  return {
    name: d.name,
    designation: d.designation || (same ? s.designation : null),
    regNo: d.regNo || (same ? s.regNo : null),
    organisation: lineOf(d) ?? s.organisation,
  };
}

/** Only what is still empty, from this doctor. */
export const completedFrom = (s: Speaker, d: Doctor): Speaker => ({
  name: s.name || d.name,
  designation: s.designation || d.designation || null,
  regNo: s.regNo || d.regNo || null,
  organisation: s.organisation || lineOf(d),
});

/** Without what came from this doctor (what was typed over it stays). `hospital`: the hospital line came from them too. */
export function withoutDoctor(s: Speaker, d: Doctor, hospital: boolean): Speaker {
  return {
    ...s,
    designation: s.designation === d.designation ? null : s.designation,
    regNo: d.regNo && digits(s.regNo) === digits(d.regNo) ? null : s.regNo,
    organisation: hospital && s.organisation === lineOf(d) ? null : s.organisation,
  };
}

/** The same doctor as listed at another hospital (Dr Jayesh Sardhara: Mulund and Raheja), else null. */
export const sameDoctorAt = (doctors: Doctor[], name: string | null, hospital: HospitalId | string): Doctor | null => {
  const d = name ? doctorNamed(name, doctors.filter((x) => x.hospital === hospital)) : null;
  return d ?? null;
};
