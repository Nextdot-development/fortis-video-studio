import { mkdtemp, writeFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { json, testDb } from "@/lib/db";
import { MIGRATIONS_DIR, migrate } from "@/lib/db/migrate";

describe("migrations", () => {
  it("applies every file once, then new files as they appear", async () => {
    const d = await testDb();
    const dir = await mkdtemp(path.join(tmpdir(), "vs-mig-"));
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    expect(await migrate(d, dir)).toEqual([]);
    await writeFile(path.join(dir, "999_extra.sql"), "create table extra (id int);");
    expect(await migrate(d, dir)).toEqual(["999_extra.sql"]);
    expect(await migrate(d, dir)).toEqual([]);
    await d.query("insert into extra values (1)");
  });

  it("rolls back a failing migration and reports it", async () => {
    const d = await testDb();
    const dir = await mkdtemp(path.join(tmpdir(), "vs-mig-"));
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    await writeFile(path.join(dir, "998_bad.sql"), "create table half (id int); select nope from nowhere;");
    await expect(migrate(d, dir)).rejects.toThrow("Migration 998_bad.sql failed");
    const tables = await d.query("select 1 from information_schema.tables where table_name = 'half'");
    expect(tables).toEqual([]);
  });

  it("stores jsonb written as $n::text::jsonb without double encoding", async () => {
    const d = await testDb();
    const [row] = await d.query<{ settings: unknown }>(
      "insert into edits (title, settings) values ($1, $2::text::jsonb) returning settings",
      ["T", json({ gain: 5, nested: { ok: true } })],
    );
    expect(row.settings).toEqual({ gain: 5, nested: { ok: true } });
    const [typed] = await d.query<{ t: string }>("select jsonb_typeof(settings) as t from edits");
    expect(typed.t).toBe("object");
  });
});
