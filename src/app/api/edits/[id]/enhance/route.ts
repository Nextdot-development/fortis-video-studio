import { getEdit } from "@/lib/edits";
import { channelLook } from "@/lib/render/enhance";
import { measureLook } from "@/lib/render/look";
import { CANVAS, withDefaults } from "@/lib/render/settings";

/**
 * The channel look for the doctor's shot (enhance.ts channelLook): the recording measured at seven moments, framed
 * as in the film, the face found by the face detector, then turned into slider values.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/edits/[id]/enhance">) {
  const edit = await getEdit((await ctx.params).id);
  const file = edit?.recording?.path;
  if (!edit || !file) return Response.json({ error: "The channel look needs the raw recording, which is not available." }, { status: 404 });
  const look = await measureLook(file, edit.recording?.duration ?? 10, withDefaults(edit.settings as never).framing, CANVAS[edit.format ?? "long"]);
  if (!look) return Response.json({ error: "The recording could not be measured. Try again." }, { status: 500 });
  return Response.json({ colour: channelLook(look), face: !!look.skin });
}
