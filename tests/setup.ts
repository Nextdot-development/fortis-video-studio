import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";
import { cleanTempDirs } from "./helpers/clips";

// Every test file gets its own storage folder; set before any app module reads it.
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "vs-storage-"));
delete process.env.DATABASE_URL;
delete process.env.STUDIO_PASSWORD;
// Brand files are read from the real import (npm run brand:import); renders write only to temp folders.
process.env.BRAND_DIR = path.join(process.cwd(), "storage", "brand");

// Each test file's storage folder and the folders its tests made are deleted when it finishes (they piled up in the
// system's temporary folder). A file still held open (Windows) is left for the system to clear.
afterAll(async () => {
  await cleanTempDirs();
  await rm(process.env.STORAGE_DIR!, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
});
