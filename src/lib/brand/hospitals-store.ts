import { readFileSync, statSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_DIR } from "./assets";
import { DEFAULT_HOSPITALS, HOSPITALS, readHospital, setHospitals, type Hospital } from "./hospitals";

/** The hospital list on disk (the Brand page changes it); without it, the four the studio started with. */
const FILE = () => path.join(BRAND_DIR, "hospitals.json");
let seen: number | null = null;

/** Reads the list again if the file changed since it was last read, and puts it in HOSPITALS. Server only. */
export function refreshHospitals(): Hospital[] {
  let mtime = 0;
  try {
    mtime = statSync(FILE()).mtimeMs;
  } catch {
    mtime = 0;
  }
  if (mtime === seen) return HOSPITALS;
  seen = mtime;
  let list = DEFAULT_HOSPITALS;
  if (mtime) {
    try {
      const raw = JSON.parse(readFileSync(FILE(), "utf8")) as unknown[];
      const read = Array.isArray(raw) ? raw.map(readHospital).filter((h): h is Hospital => !!h) : [];
      if (read.length) list = read;
    } catch {
      // A broken file: the default list until it is saved again.
    }
  }
  setHospitals(list.map((h) => ({ ...h, aliases: [...h.aliases] })));
  return HOSPITALS;
}

export async function saveHospitals(list: Hospital[]): Promise<Hospital[]> {
  await mkdir(BRAND_DIR, { recursive: true });
  const tmp = `${FILE()}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2));
  await rename(tmp, FILE());
  seen = null;
  return refreshHospitals();
}
