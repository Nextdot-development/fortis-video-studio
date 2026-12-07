import { getEdit, markFilmDownloaded } from "@/lib/edits";
import { streamFile } from "@/lib/http";
import { insideStorage } from "@/lib/storage";

const fileName = (title: string) => `${title.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "film"}.mp4`;

/**
 * Downloads the film. `?inline=1` plays it in the browser without counting as a download.
 * A full download notes that the film was downloaded (the raw recording is kept).
 */
export async function GET(req: Request, ctx: RouteContext<"/api/edits/[id]/film">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.film_path || !insideStorage(edit.film_path)) return Response.json({ error: "No film yet" }, { status: 404 });
  const inline = new URL(req.url).searchParams.get("inline") === "1";
  return streamFile(req, edit.film_path, inline ? {} : { download: fileName(edit.title), onComplete: () => void markFilmDownloaded(id) });
}
