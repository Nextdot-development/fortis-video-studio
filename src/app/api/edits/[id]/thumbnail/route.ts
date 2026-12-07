import path from "node:path";
import { getEdit } from "@/lib/edits";
import { streamFile } from "@/lib/http";
import { clearThumbnail, setThumbnail, type FileRef } from "@/lib/prepare";
import { rebuildTimeline } from "@/lib/render";
import { insideStorage } from "@/lib/storage";

type Ctx = RouteContext<"/api/edits/[id]/thumbnail">;

const baseName = (title: string) => title.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "thumbnail";

/** The thumbnail image; `?download=1` saves it as "<title>-thumbnail.<ext>". */
export async function GET(req: Request, ctx: Ctx) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.thumbnail_path;
  if (!edit || !file || !insideStorage(file)) return Response.json({ error: "No thumbnail" }, { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return streamFile(req, file, download ? { download: `${baseName(edit.title)}-thumbnail${path.extname(file)}` } : {});
}

/** Adds or replaces the thumbnail: `{ file: { upload, name } | { driveUrl } }`. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!(await getEdit(id))) return Response.json({ error: "Not found" }, { status: 404 });
  const file = ((await req.json().catch(() => null)) as { file?: FileRef } | null)?.file;
  if (!file || !(("upload" in file && typeof file.upload === "string") || ("driveUrl" in file && typeof file.driveUrl === "string")))
    return Response.json({ error: "Choose an image." }, { status: 400 });
  try {
    await setThumbnail(id, file);
    // BG cut opens on the thumbnail as its poster.
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}

/** Removes the thumbnail (it is optional). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!(await getEdit(id))) return Response.json({ error: "Not found" }, { status: 404 });
  await clearThumbnail(id);
  await rebuildTimeline(id).catch(() => null);
  return Response.json({ edit: await getEdit(id) });
}
