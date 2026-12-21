import { db } from "@/lib/db";
import { blackBorders } from "@/lib/media/borders";
import { insideStorage } from "@/lib/storage";

/** The picture inside a b-roll file's baked-in borders (null: none), as the BG cut render cuts them off. */
export async function GET(_req: Request, ctx: RouteContext<"/api/brolls/[id]/borders">) {
  const [row] = await (await db()).query<{ path: string | null; kind: string; duration: number | null }>("select path, kind, duration from brolls where id = $1", [
    (await ctx.params).id,
  ]);
  if (!row?.path || !insideStorage(row.path)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ crop: await blackBorders(row.path, row.kind === "photo" ? null : row.duration) });
}
