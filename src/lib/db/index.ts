import { mkdir } from "node:fs/promises";
import path from "node:path";
import { STORAGE_DIR } from "@/lib/storage";
import { migrate } from "./migrate";

export type Row = Record<string, unknown>;

export interface Db {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  /** Runs `fn` alone, in one transaction: nothing else on this connection runs meanwhile. */
  transaction<T>(fn: (tx: Pick<Db, "query" | "exec">) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Pass objects for jsonb columns through this and write the placeholder as `$n::text::jsonb`. */
export const json = (value: unknown) => JSON.stringify(value ?? null);

export const isServerUrl = (url: string | undefined): url is string => !!url && /^postgres(ql)?:\/\//.test(url);

/** A Postgres server (Supabase). Fails fast when it cannot be reached, so the app never waits on it. */
export async function connectServer(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { prepare: false, onnotice: () => {}, connect_timeout: 10, max: 2, idle_timeout: 60 });
  const wrap = (q: typeof sql): Pick<Db, "query" | "exec"> => ({
    query: async (text, params = []) => (await q.unsafe(text, params as never[])) as never,
    exec: async (text) => void (await q.unsafe(text)),
  });
  return {
    ...wrap(sql),
    transaction: (fn) => sql.begin((tx) => fn(wrap(tx as unknown as typeof sql))) as never,
    close: () => sql.end({ timeout: 5 }),
  };
}

async function connect(url: string | undefined): Promise<Db> {
  if (isServerUrl(url)) return connectServer(url);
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
        "Close any other `npm run dev` / `npm start`: only one copy of the app can use it at a time. If none is running, the folder is damaged: rename it and start again, and it is filled from the online copy.",
    );
  }
  return {
    query: async (text, params = []) => (await pg.query(text, params)).rows as never,
    exec: async (text) => void (await pg.exec(text)),
    transaction: (fn) =>
      pg.transaction((tx) =>
        fn({ query: async (text, params = []) => (await tx.query(text, params)).rows as never, exec: async (text) => void (await tx.exec(text)) }),
      ),
    close: () => pg.close(),
  };
}

/**
 * Where the app keeps its data: always on this computer (storage/pgdata), so it works without the internet. A Postgres
 * server in DATABASE_URL (Supabase) is kept up to date from it whenever it can be reached (sync.ts).
 */
const localUrl = () => (isServerUrl(process.env.DATABASE_URL) ? undefined : process.env.DATABASE_URL);

const g = globalThis as unknown as { __db?: Promise<Db>; __dbChecked?: number };

/** Shared connection to the database on this computer. Re-checks the migrations folder at most every 5 s so new files apply without a restart. */
export async function db(): Promise<Db> {
  g.__db ??= connect(localUrl()).then(async (d) => {
    await migrate(d);
    await (await import("./sync")).track(d);
    g.__dbChecked = Date.now();
    return d;
  });
  const d = await g.__db;
  if (Date.now() - (g.__dbChecked ?? 0) > 5000) {
    g.__dbChecked = Date.now();
    // A new table is noted for the server too.
    if ((await migrate(d)).length) await (await import("./sync")).track(d);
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
