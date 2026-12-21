import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { STORAGE_DIR } from "@/lib/storage";
import { connectServer, isServerUrl, type Db, type Row } from "./index";
import { migrate } from "./migrate";

/**
 * Working offline (the user's request, 2026-12-18). The app always reads and writes the database on this computer; the
 * Postgres server in DATABASE_URL (Supabase) is a copy of it, used by this computer only. Every change made here is
 * noted in `sync_outbox` (a trigger on each table) and sent to the server whenever it can be reached, in the order the
 * rows were first changed (a parent before the rows that point to it). The server is never changed from anywhere
 * else, so nothing has to be merged.
 *
 * The first time this computer reaches a server (or a different one), the local copy is made the same as the server,
 * which holds the latest data: what is only here and was changed while offline (in the outbox) is kept and sent up;
 * any other row only here is dropped, after the whole local copy has been saved to storage/backups. A server with no
 * edits at all is filled from this computer instead.
 */

/** Tables of the sync itself, on this computer only. */
const OWN = new Set(["schema_migrations", "sync_outbox", "sync_state"]);

/** Notes every change to the app's tables in the outbox. Run after each migration (new tables get it too). */
export async function track(d: Pick<Db, "query" | "exec">): Promise<void> {
  await d.exec(`
    create table if not exists sync_outbox (seq bigserial primary key, tbl text not null, pk jsonb not null);
    create table if not exists sync_state (key text primary key, value jsonb not null);
    create or replace function sync_note() returns trigger language plpgsql as $$
    declare r jsonb := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
    begin
      insert into sync_outbox (tbl, pk) select TG_TABLE_NAME, jsonb_object_agg(k, r -> k) from unnest(TG_ARGV) k;
      return null;
    end $$;`);
  for (const t of await tables(d)) {
    if (!t.pk.length) continue;
    const args = t.pk.map((k) => `'${k}'`).join(", ");
    await d.exec(`create or replace trigger sync_note after insert or update or delete on ${q(t.name)} for each row execute function sync_note(${args})`);
  }
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

type Table = { name: string; pk: string[]; columns: string[] };

/** The app's tables (not the sync's own), their primary key and columns. */
async function tables(d: Pick<Db, "query">): Promise<Table[]> {
  const rows = await d.query<{ name: string; columns: string[]; pk: string[] | null }>(`
    select c.relname as name,
      array(select a.attname::text from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped order by a.attnum) as columns,
      array(select a.attname::text from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
            where i.indrelid = c.oid and i.indisprimary order by array_position(i.indkey, a.attnum)) as pk
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
    order by c.oid`);
  return rows.filter((r) => !OWN.has(r.name)).map((r) => ({ name: r.name, columns: r.columns, pk: r.pk ?? [] }));
}

/**
 * `where` matching one row by its primary key, given as JSON in parameter `$n`. Always `::text::jsonb` in this file: given a
 * plain `::jsonb`, the server's driver (postgres.js) writes the JSON text as JSON once more, and every save failed (2026-12-21).
 */
const byKey = (t: Table, n: number) => t.pk.map((k) => `${q(t.name)}.${q(k)} = (jsonb_populate_record(null::${q(t.name)}, $${n}::text::jsonb)).${q(k)}`).join(" and ");

/** Writes one row (as JSON) into `t` on `d`: added, or every column it carries replaced. */
async function put(d: Pick<Db, "query">, t: Table, row: Row) {
  const cols = t.columns.filter((c) => c in row);
  const list = cols.map(q).join(", ");
  const rest = cols.filter((c) => !t.pk.includes(c));
  await d.query(
    `insert into ${q(t.name)} (${list}) select ${list} from jsonb_populate_record(null::${q(t.name)}, $1::text::jsonb)
     on conflict (${t.pk.map(q).join(", ")}) do ${rest.length ? `update set ${rest.map((c) => `${q(c)} = excluded.${q(c)}`).join(", ")}` : "nothing"}`,
    [JSON.stringify(row)],
  );
}

export type SyncState = {
  /** DATABASE_URL names a server to keep up to date. */
  enabled: boolean;
  /** The server answered the last time it was tried. */
  online: boolean;
  /** Changes made here not yet on the server. */
  pending: number;
  /** When the server last had every change. */
  syncedAt: string | null;
  /** Why the last try failed, in plain words (null when it worked). */
  error: string | null;
};

/** Changes made here not yet on the server. */
export async function pendingChanges(local: Pick<Db, "query">): Promise<number> {
  const [r] = await local.query<{ n: number }>("select count(distinct (tbl, pk))::int as n from sync_outbox");
  return r?.n ?? 0;
}

/** Saves every row of the local copy as JSON in storage/backups, before rows are dropped from it. */
async function backup(local: Pick<Db, "query">, ts: Table[], dir: string): Promise<string> {
  const out: Record<string, Row[]> = {};
  for (const t of ts) out[t.name] = (await local.query<{ r: Row }>(`select to_jsonb(t) as r from ${q(t.name)} t`)).map((x) => x.r);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `local-database-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(file, JSON.stringify(out));
  return file;
}

/** Which server this copy was last made the same as (no password kept). */
export const serverId = (url: string) => {
  const u = new URL(url);
  return createHash("sha1").update(`${u.hostname}:${u.port}${u.pathname}:${decodeURIComponent(u.username)}`).digest("hex").slice(0, 16);
};

/**
 * Makes the local copy the same as the server the first time it is reached (see the top of this file). Returns true
 * when the copy was linked now.
 */
export async function link(local: Db, server: Db, id: string, backups = path.join(STORAGE_DIR, "backups")): Promise<boolean> {
  const [state] = await local.query<{ value: string }>("select value from sync_state where key = 'server'");
  if (state?.value === id) return false;
  const ts = await tables(local);
  const remote = new Map((await tables(server)).map((t) => [t.name, t]));
  // A failure here is a lost connection, not an empty server (its tables are made before this): tried again later. Taken
  // for empty, this copy would never get the server's edits.
  const [{ n: serverEdits }] = await server.query<{ n: number }>("select count(*)::int as n from edits");
  if (serverEdits === 0) {
    // A new, empty server: everything here goes up.
    await local.transaction(async (tx) => {
      await tx.exec("delete from sync_outbox");
      for (const t of ts) if (t.pk.length) await tx.query(`insert into sync_outbox (tbl, pk) select $1, jsonb_build_object(${t.pk.map((k) => `'${k}', ${q(k)}`).join(", ")}) from ${q(t.name)}`, [t.name]);
      await tx.query("insert into sync_state (key, value) values ('server', $1::text::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(id)]);
    });
    return true;
  }
  const rows: Record<string, Row[]> = {};
  for (const t of ts) if (remote.has(t.name)) rows[t.name] = (await server.query<{ r: Row }>(`select to_jsonb(t) as r from ${q(t.name)} t`)).map((x) => x.r);
  await backup(local, ts, backups);
  await local.transaction(async (tx) => {
    // Without the triggers (and the links between tables) while the copy is replaced.
    await tx.exec("set local session_replication_role = replica");
    for (const t of ts) {
      if (!t.pk.length || !rows[t.name]) continue;
      const kept = `not exists (select 1 from sync_outbox o where o.tbl = '${t.name}' and o.pk = jsonb_build_object(${t.pk.map((k) => `'${k}', ${q(t.name)}.${q(k)}`).join(", ")}))`;
      await tx.exec(`delete from ${q(t.name)} where ${kept}`);
      const changedHere = new Set((await tx.query<{ pk: Row }>("select distinct pk from sync_outbox where tbl = $1", [t.name])).map((r) => JSON.stringify(t.pk.map((k) => r.pk[k]))));
      for (const r of rows[t.name]) if (!changedHere.has(JSON.stringify(t.pk.map((k) => r[k])))) await put(tx, t, r);
    }
    await tx.query("insert into sync_state (key, value) values ('server', $1::text::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(id)]);
  });
  return true;
}

/**
 * Sends every change in the outbox to the server, oldest first, each row as it is here now (or its deletion).
 * A row the server refuses is left in the outbox and tried again next time; the others still go.
 */
export async function push(local: Db, server: Db): Promise<{ sent: number; failed: string | null }> {
  const ts = new Map((await tables(server)).map((t) => [t.name, t]));
  let sent = 0;
  let failed: string | null = null;
  const skip: number[] = [];
  for (;;) {
    const batch = await local.query<{ tbl: string; pk: Row; last: string }>(
      `select tbl, pk, max(seq)::text as last from sync_outbox where not (seq = any($1::bigint[])) group by tbl, pk order by min(seq) limit 200`,
      [skip],
    );
    if (!batch.length) break;
    for (const b of batch) {
      const t = ts.get(b.tbl);
      const done = () => local.query("delete from sync_outbox where tbl = $1 and pk = $2::text::jsonb and seq <= $3::bigint", [b.tbl, JSON.stringify(b.pk), b.last]);
      if (!t?.pk.length) {
        await done();
        continue;
      }
      try {
        const [row] = await local.query<{ r: Row }>(`select to_jsonb(${q(t.name)}) as r from ${q(t.name)} where ${byKey(t, 1)}`, [JSON.stringify(b.pk)]);
        if (row) await put(server, t, row.r);
        else await server.query(`delete from ${q(t.name)} where ${byKey(t, 1)}`, [JSON.stringify(b.pk)]);
        await done();
        sent++;
      } catch (err) {
        failed ??= `${b.tbl}: ${(err as Error).message}`;
        skip.push(...(await local.query<{ seq: string }>("select seq::text from sync_outbox where tbl = $1 and pk = $2::text::jsonb", [b.tbl, JSON.stringify(b.pk)])).map((r) => Number(r.seq)));
      }
    }
  }
  return { sent, failed };
}

// ---- The background loop -------------------------------------------------------------------------------------------

const g = globalThis as unknown as { __sync?: { state: SyncState; timer?: NodeJS.Timeout; running?: Promise<void>; server?: Db; migrated?: boolean } };

/** How often the server is tried: soon after a change, less often while it cannot be reached. */
const EVERY = 15_000;

const plain = (err: unknown) => {
  const m = (err as Error)?.message ?? String(err);
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|timeout|CONNECT_TIMEOUT/i.test(m)) return "No internet connection, or the database server cannot be reached.";
  return m.slice(0, 300);
};

/** One round: reach the server, link the copy the first time, send the changes. Never throws. */
export async function syncNow(): Promise<SyncState> {
  const s = (g.__sync ??= { state: { enabled: false, online: false, pending: 0, syncedAt: null, error: null } });
  const url = process.env.DATABASE_URL;
  s.state.enabled = isServerUrl(url);
  const { db } = await import("./index");
  const local = await db();
  if (!isServerUrl(url)) {
    s.state.pending = 0;
    return s.state;
  }
  s.running ??= (async () => {
    try {
      s.server ??= await connectServer(url);
      await s.server.query("select 1");
      if (!s.migrated) {
        await migrate(s.server);
        s.migrated = true;
      }
      await link(local, s.server, serverId(url));
      const { failed } = await push(local, s.server);
      s.state.online = true;
      s.state.error = failed && `Some changes could not be saved online yet (${failed}).`;
      if (!failed) s.state.syncedAt = new Date().toISOString();
    } catch (err) {
      s.state.online = false;
      s.state.error = plain(err);
      // A fresh connection next time (the old one may hold a failed lookup).
      await s.server?.close().catch(() => {});
      s.server = undefined;
      s.migrated = false;
    } finally {
      s.state.pending = await pendingChanges(local).catch(() => s.state.pending);
      s.running = undefined;
    }
  })();
  await s.running;
  return s.state;
}

/** The sync's state for the screen, with the number of changes waiting counted now. */
export async function syncState(): Promise<SyncState> {
  const s = (g.__sync ??= { state: { enabled: isServerUrl(process.env.DATABASE_URL), online: false, pending: 0, syncedAt: null, error: null } });
  const { db } = await import("./index");
  s.state.pending = await pendingChanges(await db()).catch(() => s.state.pending);
  return s.state;
}

/** How long a start waits for the first copy from the server. */
const FIRST_COPY = 60_000;

/**
 * A new local copy (a new computer, or a damaged one set aside) is filled from the server before the app opens, so it
 * does not open looking empty. Without the internet, or after FIRST_COPY, it opens anyway and is filled later.
 */
export async function firstCopy(): Promise<void> {
  if (!isServerUrl(process.env.DATABASE_URL)) return;
  const { db } = await import("./index");
  const linked = await (await db()).query("select 1 from sync_state where key = 'server'");
  if (linked.length) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([syncNow(), new Promise((r) => (timer = setTimeout(r, FIRST_COPY)))]);
  clearTimeout(timer);
}

/** Starts trying the server in the background, at once and then every EVERY ms (once per process). */
export function startSync() {
  const s = (g.__sync ??= { state: { enabled: false, online: false, pending: 0, syncedAt: null, error: null } });
  if (s.timer || !isServerUrl(process.env.DATABASE_URL)) return;
  void syncNow();
  s.timer = setInterval(() => {
    // Nothing to send and already linked: only a quick count, no network.
    void (async () => {
      const { db } = await import("./index");
      const n = await pendingChanges(await db()).catch(() => 1);
      if (n > 0 || !s.state.online) await syncNow();
    })();
  }, EVERY);
  s.timer.unref?.();
}
