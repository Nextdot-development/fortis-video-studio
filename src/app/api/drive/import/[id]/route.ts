import { cancelDriveImport, driveImport } from "@/lib/drive-import";

/** Progress of a Drive import. */
export async function GET(_req: Request, ctx: RouteContext<"/api/drive/import/[id]">) {
  const job = driveImport((await ctx.params).id);
  return job ? Response.json({ import: job }) : Response.json({ error: "Import not found. Start it again." }, { status: 404 });
}

/** Stops a Drive import and deletes what was downloaded. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/drive/import/[id]">) {
  await cancelDriveImport((await ctx.params).id);
  return Response.json({ ok: true });
}
