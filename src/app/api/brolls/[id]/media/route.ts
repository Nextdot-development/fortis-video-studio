import { db } from "@/lib/db";
import { streamFile } from "@/lib/http";
import { insideStorage } from "@/lib/storage";

export async function GET(req: Request, ctx: RouteContext<"/api/brolls/[id]/media">) {
  const [row] = await (await db()).query<{ path: string | null }>("select path from brolls where id = $1", [(await ctx.params).id]);
  if (!row?.path || !insideStorage(row.path)) return Response.json({ error: "Not found" }, { status: 404 });
  return streamFile(req, row.path);
}
