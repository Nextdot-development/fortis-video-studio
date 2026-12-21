import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { DOCTORS_PDF, listDoctors, readDoctor, readDoctorsPdf, saveDoctors, sortDoctors } from "@/lib/brand/doctors";

/** The doctors for the name plate (filled from Fortis Doctors.pdf the first time). */
export async function GET() {
  return Response.json({ doctors: sortDoctors(await listDoctors()) });
}

/**
 * Adds a doctor `{ name, designation, hospital, organisation? }`, or with `?from=pdf` adds the doctors in
 * fortis_assests/Fortis Doctors.pdf that are not in the list yet (same name at the same hospital).
 */
export async function POST(req: Request) {
  const doctors = await listDoctors();
  if (new URL(req.url).searchParams.get("from") === "pdf") {
    if (!existsSync(DOCTORS_PDF)) return Response.json({ error: "fortis_assests/Fortis Doctors.pdf is not there." }, { status: 404 });
    const key = (d: { name: string; hospital: string | null }) => `${d.name.toLowerCase().replace(/^dr\.?\s+/, "")}|${d.hospital}`;
    const have = new Set(doctors.map(key));
    const fresh = (await readDoctorsPdf(new Uint8Array(await readFile(DOCTORS_PDF)))).filter((d) => !have.has(key(d)));
    await saveDoctors([...doctors, ...fresh]);
    return Response.json({ doctors: sortDoctors(await listDoctors()), added: fresh.length });
  }
  const d = readDoctor(await req.json().catch(() => null));
  if (!d) return Response.json({ error: "Give the doctor's name." }, { status: 400 });
  const doctor = { id: randomUUID(), ...d };
  await saveDoctors([...doctors, doctor]);
  return Response.json({ doctors: sortDoctors(await listDoctors()), doctor });
}
