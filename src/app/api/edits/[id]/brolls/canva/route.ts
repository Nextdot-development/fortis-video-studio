import { rm } from "node:fs/promises";
import { canvaPages } from "@/lib/canva-import";
import { getEdit } from "@/lib/edits";
import { brollSlides, pagesToSlides } from "@/lib/plan/canva-match";
import { prepareBroll, uploadPath, type FileRef } from "@/lib/prepare";
import { rebuildTimeline } from "@/lib/render";

/**
 * A Canva download (`{ file }`, a zip of one MP4 per page) put on the edit's slides: page 1 on the first b-roll slide,
 * page 2 on the second, and so on, replacing what those slides had. Says how many pages or slides were left over.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/brolls/canva">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { file?: FileRef } | null;
  if (!body?.file) return Response.json({ error: "Give the Canva download (a zip)." }, { status: 400 });
  const slides = brollSlides(edit.plan, edit.format === "long" && edit.kind !== "testimonial-doctor-long");
  if (!slides.length) return Response.json({ error: "The planning document names no slides to put the pages on." }, { status: 422 });
  try {
    const pages = await canvaPages(body.file);
    const { picks, extraPages, slidesWithout } = pagesToSlides(pages, slides);
    for (const [slide, page] of Object.entries(picks)) await prepareBroll(id, Number(slide), { upload: page.upload, name: page.name });
    // Pages with no slide to go on are not kept.
    const used = new Set(Object.values(picks).map((p) => p.upload));
    for (const p of pages) if (!used.has(p.upload)) await rm(await uploadPath(p.upload).catch(() => ""), { force: true }).catch(() => {});
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id), placed: Object.keys(picks).length, pictures: Object.values(picks).filter((p) => p.kind === "photo").length, extraPages, slidesWithout });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
