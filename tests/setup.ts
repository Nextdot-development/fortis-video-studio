import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Every test file gets its own storage folder; set before any app module reads it.
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "vs-storage-"));
delete process.env.DATABASE_URL;
delete process.env.STUDIO_PASSWORD;
// Brand files are read from the real import (npm run brand:import); renders write only to temp folders.
process.env.BRAND_DIR = path.join(process.cwd(), "storage", "brand");
