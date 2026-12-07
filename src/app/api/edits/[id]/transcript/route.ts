import { getEdit, updateEdit } from "@/lib/edits";
import { whisperAvailable } from "@/lib/media/transcribe";
import { defaultTimeline, recordingTranscript } from "@/lib/render";

/**
 * Transcribes the edit's recording (if not done yet, or again with `?again=1`) and rebuilds the timeline: text
 * panels line up with the spoken words and the speech is tidied.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/transcript">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.recording) return Response.json({ error: "Not found" }, { status: 404 });
  if (!edit.recording.path && !edit.recording.transcript) return Response.json({ error: "The raw recording has been deleted, so it can’t be transcribed." }, { status: 409 });
  if (!whisperAvailable()) return Response.json({ error: "whisper.cpp is not installed on this computer (tools/whisper)." }, { status: 409 });
  const again = new URL(req.url).searchParams.get("again") === "1";
  if (again && !edit.recording.path) return Response.json({ error: "The raw recording has been deleted, so it can’t be transcribed again." }, { status: 409 });
  const words = await recordingTranscript(edit.recording, undefined, again);
  if (!words) return Response.json({ error: "The recording could not be transcribed. Try again." }, { status: 500 });
  const fresh = (await getEdit(id))!;
  if (fresh.status !== "rendering") await updateEdit(id, { timeline: await defaultTimeline(fresh) });
  return Response.json({ edit: await getEdit(id) });
}
