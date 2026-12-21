import { addFont, addMusic, deleteFont, deleteMusic, deleteSlot, replaceSlot } from "@/lib/brand/manage";
import { uploadPath } from "@/lib/prepare";

type Body = { slot?: string; kind?: "music" | "font"; upload?: string; name?: string };

/**
 * Adds or replaces a brand file. The file arrives through /api/uploads first. `slot`: a single file (a hospital's
 * logo or end screen, a template, the transition sound …), replaced; `kind` "music" or "font": one more track or font.
 */
export async function POST(req: Request) {
  const body = ((await req.json().catch(() => ({}))) as Body) ?? {};
  if (!body.upload || (!body.slot && !body.kind)) return Response.json({ error: "Upload a file first." }, { status: 400 });
  let src: string;
  try {
    src = await uploadPath(body.upload);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
  const name = body.name ?? "";
  try {
    if (body.kind === "music") return Response.json({ ok: true, music: await addMusic(src, name) });
    if (body.kind === "font") return Response.json({ ok: true, font: await addFont(src, name) });
    await replaceSlot(body.slot!, src, name);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}

/** Deletes a brand file a film can do without: `?slot=`, `?music=` (its file) or `?font=` (its file). */
export async function DELETE(req: Request) {
  const q = new URL(req.url).searchParams;
  try {
    if (q.get("music")) await deleteMusic(q.get("music")!);
    else if (q.get("font")) await deleteFont(q.get("font")!);
    else if (q.get("slot")) await deleteSlot(q.get("slot")!);
    else return Response.json({ error: "Say which file." }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
