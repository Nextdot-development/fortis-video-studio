import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { getDocumentProxy } from "unpdf";
import { BRAND_DIR } from "./assets";
import { type HospitalId } from "./hospitals";
import { refreshHospitals } from "./hospitals-store";

/**
 * The doctors the editors pick from for the name plate: name, designation, registration number and hospital. Kept in the brand folder
 * (doctors.json) and changed on the Brand page; first filled from fortis_assests/Fortis Doctors.pdf.
 */
export type { Doctor } from "./doctor-match";
import type { Doctor } from "./doctor-match";
export { completeFromDoctors, doctorNamed } from "./doctor-match";

const FILE = () => path.join(BRAND_DIR, "doctors.json");
export const DOCTORS_PDF = path.join(/* turbopackIgnore: true */ process.cwd(), "fortis_assests", "Fortis Doctors.pdf");

/** The PDF's pages, one hospital each, in order (confirmed by the editors, 2026-12-09). */
const PAGE_HOSPITALS: HospitalId[] = ["mulund", "vashi", "kalyan", "raheja"];

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/\s*-\s*$/, "").trim();
const isHospital = (id: unknown): id is HospitalId => refreshHospitals().some((h) => h.id === id);

/**
 * Doctors read from the PDF's table (a page a hospital): the left column the name, then the designation, and a third
 * cell when a hospital line is written beside it. A designation that fell on the row below its name is joined to it.
 */
export async function readDoctorsPdf(data: Uint8Array): Promise<Doctor[]> {
  const pdf = await getDocumentProxy(data);
  const out: Doctor[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .flatMap((it) => ("str" in it && it.str.trim() ? [{ x: it.transform[4], y: it.transform[5], w: it.width, text: it.str }] : []))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const header = items.find((i) => /^designation$/i.test(i.text.trim()));
    if (!header) continue;
    const designationX = header.x;
    const rows: (typeof items)[] = [];
    for (const it of items) {
      const row = rows.at(-1);
      if (row && Math.abs(row[0].y - it.y) <= 2.5) row.push(it);
      else rows.push([it]);
    }
    const hospital = PAGE_HOSPITALS[p - 1] ?? null;
    for (const row of rows) {
      if (row[0].y >= header.y - 1) continue;
      // Cells: runs of text with a gap between them.
      const cells: { x: number; text: string }[] = [];
      let end = -Infinity;
      for (const it of row.sort((a, b) => a.x - b.x)) {
        // A new cell after a gap, and always where the designation column starts (a long name runs close to it).
        const crosses = cells.length > 0 && cells.at(-1)!.x < designationX - 5 && it.x >= designationX - 5;
        if (it.x - end > 6 || !cells.length || crosses) cells.push({ x: it.x, text: it.text });
        else cells.at(-1)!.text += (/\s$/.test(cells.at(-1)!.text) ? "" : " ") + it.text;
        end = it.x + it.w;
      }
      const name = cells.find((c) => c.x < designationX - 5);
      const rest = cells.filter((c) => c.x >= designationX - 5);
      const designation = rest[0] ? clean(rest[0].text) : "";
      const organisation = rest[1] ? clean(rest[1].text) : null;
      if (name) out.push({ id: randomUUID(), name: clean(name.text), designation, hospital, ...(organisation ? { organisation } : {}) });
      else if (designation && out.at(-1) && !out.at(-1)!.designation) out.at(-1)!.designation = designation;
    }
  }
  return out.filter((d) => d.name);
}

/** The list; filled from the PDF the first time (when there is no list yet). */
export async function listDoctors(): Promise<Doctor[]> {
  if (existsSync(FILE())) {
    const raw = JSON.parse(await readFile(FILE(), "utf8")) as Doctor[];
    return raw.filter((d) => d && typeof d.name === "string").map((d) => ({ ...d, hospital: isHospital(d.hospital) ? d.hospital : null }));
  }
  if (!existsSync(DOCTORS_PDF)) return [];
  const doctors = await readDoctorsPdf(new Uint8Array(await readFile(DOCTORS_PDF)));
  await saveDoctors(doctors);
  return doctors;
}

export async function saveDoctors(doctors: Doctor[]): Promise<void> {
  await mkdir(BRAND_DIR, { recursive: true });
  const tmp = `${FILE()}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(sortDoctors(doctors), null, 2));
  await rename(tmp, FILE());
}

/** By name, the "Dr" left out. */
export const sortDoctors = (d: Doctor[]) => [...d].sort((a, b) => sortName(a.name).localeCompare(sortName(b.name)) || (a.hospital ?? "").localeCompare(b.hospital ?? ""));
const sortName = (n: string) => n.replace(/^dr\.?\s+/i, "").toLowerCase();

/** A doctor as typed on the Brand page, tidied; null when there is no name. */
export function readDoctor(v: unknown): Omit<Doctor, "id"> | null {
  const d = v as Partial<Doctor> | null;
  const name = typeof d?.name === "string" ? clean(d.name).slice(0, 120) : "";
  if (!name) return null;
  const designation = typeof d?.designation === "string" ? clean(d.designation).slice(0, 200) : "";
  const organisation = typeof d?.organisation === "string" && d.organisation.trim() ? clean(d.organisation).slice(0, 120) : null;
  const regNo = typeof d?.regNo === "string" && d.regNo.trim() ? clean(d.regNo).slice(0, 40) : null;
  return { name, designation, hospital: isHospital(d?.hospital) ? d.hospital : null, ...(organisation ? { organisation } : {}), ...(regNo ? { regNo } : {}) };
}

