import { mkdir } from "node:fs/promises";
import path from "node:path";
import { STORAGE_DIR } from "@/lib/storage";
import { migrate } from "./migrate";

export type Row = Record<string, unknown>;

export interface Db {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

/** Pass objects for jsonb columns through this and write the placeholder as `$n::text::jsonb`. */
export const json = (value: unknown) => JSON.stringify(value ?? null);

async function connect(url: string | undefined): Promise<Db> {
  if (url && /^postgres(ql)?:\/\//.test(url)) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { prepare: false, onnotice: () => {} });
    return {
      query: async (text, params = []) => (await sql.unsafe(text, params as never[])) as never,
      exec: async (text) => void (await sql.unsafe(text)),
      close: () => sql.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dataDir = url ?? path.join(STORAGE_DIR, "pgdata");
  // A fresh storage folder may not exist yet; PGlite cannot create missing parents.
  if (!dataDir.includes("://")) await mkdir(/* turbopackIgnore: true */ path.dirname(dataDir), { recursive: true });
  const pg = new PGlite(dataDir);
  try {
    await pg.waitReady;
  } catch (err) {
    throw new Error(
      `The local database in ${dataDir} could not be opened (${(err as Error).message}). ` +
        "Only one copy of the app can use it at a time: close any other `npm run dev` / `npm start` first.",
    );
  }
  return {
    query: async (text, params = []) => (await pg.query(text, params)).rows as never,
    exec: async (text) => void (await pg.exec(text)),
    close: () => pg.close(),
  };
}

const g = globalThis as unknown as { __db?: Promise<Db>; __dbChecked?: number };

/** Shared connection. Re-checks the migrations folder at most every 5 s so new files apply without a restart. */
export async function db(): Promise<Db> {
  g.__db ??= connect(process.env.DATABASE_URL).then(async (d) => {
    await migrate(d);
    g.__dbChecked = Date.now();
    return d;
  });
  const d = await g.__db;
  if (Date.now() - (g.__dbChecked ?? 0) > 5000) {
    g.__dbChecked = Date.now();
    await migrate(d);
  }
  return d;
}

/** For tests: a fresh in-memory database with all migrations applied. */
export async function testDb(): Promise<Db> {
  const d = await connect("memory://");
  await migrate(d);
  g.__db = Promise.resolve(d);
  g.__dbChecked = Date.now();
  return d;
}
