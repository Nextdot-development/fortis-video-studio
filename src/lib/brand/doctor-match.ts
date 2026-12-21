import { HOSPITALS, type HospitalId } from "./hospitals";

/** Matching doctors by name (safe in the browser): the Doctors list against a planning document or a typed name. */

export type Doctor = {
  id: string;
  name: string;
  designation: string;
  /** Whose logo and end screen; null when not known. */
  hospital: HospitalId | null;
  /** The hospital line when it is not the hospital's usual name ("Fortis Hospitals, Mumbai"). */
  organisation?: string | null;
  /** Medical registration number (state medical council), shown on the name plate. */
  regNo?: string | null;
};

const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bdr\b\.?/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

/**
 * Where `name` (a doctor's) is said in `words`: its first name followed by its surname, with at most one word between
 * (a middle initial: "Aditya J Nanavati" for Dr Aditya Nanavati). -1 when it is not there.
 */
function findName(words: string[], name: string): number {
  const n = tokens(name).filter((t) => t.length > 1);
  if (n.length < 2) return -1;
  const [first, last] = [n[0], n.at(-1)!];
  for (let i = 0; i < words.length; i++) {
    if (words[i] !== first) continue;
    if (words[i + 1] === last || words[i + 2] === last) return i;
  }
  return -1;
}

/**
 * The doctor in the list whose name this is (as typed or pasted), or null. A name listed at two hospitals (Dr Jayesh
 * Sardhara: Mulund and Raheja) is only taken when `hospital` says which.
 */
export function doctorNamed(name: string, doctors: Doctor[], hospital: HospitalId | null = null): Doctor | null {
  const words = tokens(name);
  if (words.length < 2) return null;
  const found = doctors.filter((d) => findName(words, d.name) === 0 && tokens(d.name).length >= words.length - 1);
  return pickOne(found, hospital);
}

/** One doctor of those with this name: the only one, else the one at `hospital`. */
function pickOne(found: Doctor[], hospital: HospitalId | null): Doctor | null {
  if (found.length <= 1) return found[0] ?? null;
  return found.find((d) => d.hospital === hospital) ?? null;
}

/**
 * A planning document's doctor and hospital completed from the Doctors list: the doctor it names (on its doctor line,
 * else anywhere in `text`, the first one mentioned) gives the designation, registration number and hospital the document left out. What the
 * document says is kept.
 */
export function completeFromDoctors<P extends { speaker: { name: string | null; designation: string | null; organisation: string | null; regNo?: string | null }; hospital: HospitalId | null }>(
  plan: P,
  text: string,
  doctors: Doctor[],
): P {
  if (plan.speaker.name && plan.speaker.designation && plan.hospital && plan.speaker.regNo) return plan;
  let doctor = plan.speaker.name ? doctorNamed(plan.speaker.name, doctors, plan.hospital) : null;
  if (!doctor && !plan.speaker.name) {
    // The first doctor mentioned (a name listed at two hospitals only when the document names one of them).
    const words = tokens(text);
    let at = Infinity;
    let same: Doctor[] = [];
    for (const d of doctors) {
      const i = findName(words, d.name);
      if (i < 0 || i > at) continue;
      if (i < at) [at, same] = [i, [d]];
      else same.push(d);
    }
    doctor = pickOne(same, plan.hospital);
  }
  if (!doctor) return plan;
  const hospital = plan.hospital ?? doctor.hospital;
  return {
    ...plan,
    hospital,
    speaker: {
      ...plan.speaker,
      name: plan.speaker.name ?? doctor.name,
      designation: plan.speaker.designation ?? (doctor.designation || null),
      ...(plan.speaker.regNo || doctor.regNo ? { regNo: plan.speaker.regNo || doctor.regNo } : {}),
      organisation: plan.speaker.organisation ?? doctor.organisation ?? (hospital ? (HOSPITALS.find((h) => h.id === hospital)?.name ?? null) : null),
    },
  };
}
