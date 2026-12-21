import { getEdit } from "@/lib/edits";
import { changeRecordingParts, type FileRef, type PartsChange } from "@/lib/prepare";

const isRef = (r: unknown): r is FileRef =>
  !!r && typeof r === "object" && (("upload" in r && typeof r.upload === "string") || ("driveUrl" in r && typeof r.driveUrl === "string"));

/**
 * Changes what the recording is made of: `{ parts: [{ part: n } | { file: { upload, name } | { driveUrl } }] }` in the
 * order wanted (a part left out is removed). The recording is joined again and the edit rebuilt in the background.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/recording">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.recording) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering" || edit.status === "preparing") return Response.json({ error: "Wait until the edit is ready, then change the recording." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { parts?: unknown } | null;
  const parts = Array.isArray(body?.parts) ? body.parts : null;
  if (!parts?.length || parts.length > 50) return Response.json({ error: "Keep at least one part of the recording." }, { status: 400 });
  const change: PartsChange = [];
  for (const p of parts as { part?: unknown; file?: unknown }[]) {
    if (Number.isInteger(p?.part) && (p.part as number) >= 0) change.push({ part: p.part as number });
    else if (isRef(p?.file)) change.push({ file: p.file });
    else return Response.json({ error: "Each part is one of the recording's parts or a new file." }, { status: 400 });
  }
  try {
    await changeRecordingParts(id, change);
    return Response.json({ edit: await getEdit(id) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
