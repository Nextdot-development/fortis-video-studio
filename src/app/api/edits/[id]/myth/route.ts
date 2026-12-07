import { getEdit } from "@/lib/edits";
import { streamFile } from "@/lib/http";
import { setMythFile, type FileRef } from "@/lib/prepare";
import { mythSettings, rebuildTimeline } from "@/lib/render";
import { insideStorage } from "@/lib/storage";

type Ctx = RouteContext<"/api/edits/[id]/myth">;
type Which = "voice" | "photo";
const which = (v: unknown): Which | null => (v === "voice" || v === "photo" ? v : null);

/** Myth vs Fact: `?file=voice` plays the questions read aloud, `?file=photo` shows the doctor's photo. */
export async function GET(req: Request, ctx: Ctx) {
  const edit = await getEdit((await ctx.params).id);
  const w = which(new URL(req.url).searchParams.get("file"));
  const file = edit && w ? mythSettings(edit)[w] : null;
  if (!file || !insideStorage(file)) return Response.json({ error: "Not found" }, { status: 404 });
  return streamFile(req, file);
}

/** Adds, replaces (`{ which, file }`) or removes (`{ which, file: null }`) the question voice or the doctor's photo. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering") return Response.json({ error: "Wait for the render to finish." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { which?: unknown; file?: FileRef | null } | null;
  const w = which(body?.which);
  const file = body?.file ?? null;
  if (!w) return Response.json({ error: "Say which file: voice or photo." }, { status: 400 });
  if (file && !(("upload" in file && typeof file.upload === "string") || ("driveUrl" in file && typeof file.driveUrl === "string")))
    return Response.json({ error: "Choose a file." }, { status: 400 });
  try {
    await setMythFile(id, w, file);
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
