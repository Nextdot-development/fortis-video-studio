import { getEdit } from "@/lib/edits";
import { streamFile } from "@/lib/http";
import { setQuestionVoice, type FileRef } from "@/lib/prepare";
import { rebuildTimeline } from "@/lib/render";
import { askSettings } from "@/lib/render/ask-expert";
import { insideStorage } from "@/lib/storage";

type Ctx = RouteContext<"/api/edits/[id]/question">;

/** Ask the Expert: plays the question read aloud. */
export async function GET(req: Request, ctx: Ctx) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit ? askSettings(edit.settings).voice : null;
  if (!file || !insideStorage(file)) return Response.json({ error: "Not found" }, { status: 404 });
  return streamFile(req, file);
}

/** Adds, replaces (`{ file }`) or removes (`{ file: null }`) the question voice, then rebuilds the edit. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering") return Response.json({ error: "Wait for the render to finish." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { file?: FileRef | null } | null;
  const file = body?.file ?? null;
  if (file && !(("upload" in file && typeof file.upload === "string") || ("driveUrl" in file && typeof file.driveUrl === "string")))
    return Response.json({ error: "Choose a file." }, { status: 400 });
  try {
    await setQuestionVoice(id, file);
    await rebuildTimeline(id);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
