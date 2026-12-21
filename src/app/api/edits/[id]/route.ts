import { deleteEdit, getEdit, updateEdit, type Edit } from "@/lib/edits";
import { planned, rebuildTimeline, warmCutout } from "@/lib/render";
import { rangeForCuts } from "@/lib/render/cuts";
import { cleanGuard } from "@/lib/render/guard";
import type { MythQuestion } from "@/lib/render/myth";

const EDITABLE = ["title", "hospital", "speaker", "plan", "settings"] as const;

/** A time range from the browser, only when both ends are numbers in order. */
const range = (a: { from?: unknown; to?: unknown } | null | undefined) =>
  a && Number.isFinite(a.from) && Number.isFinite(a.to) && Number(a.to) > Number(a.from) && Number(a.from) >= 0 ? { from: Number(a.from), to: Number(a.to) } : null;

/** Questions as the browser sends them: text, and answer times set by hand. */
function cleanQuestions(v: unknown): MythQuestion[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 30).flatMap((q) => {
    const text = typeof q?.text === "string" ? q.text.trim().slice(0, 300) : "";
    if (!text) return [];
    return [{ text, answer: range(q?.answer) }];
  });
}

export async function GET(_req: Request, ctx: RouteContext<"/api/edits/[id]">) {
  const edit = await getEdit((await ctx.params).id);
  return edit ? Response.json({ edit }) : Response.json({ error: "Not found" }, { status: 404 });
}

/** Saves edits from the panel. Settings are merged per section; the timeline is rebuilt when it depends on the change. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/edits/[id]">) {
  const { id } = await ctx.params;
  const current = await getEdit(id);
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });
  if (current.status === "rendering") return Response.json({ error: "Wait for the render to finish." }, { status: 409 });
  const body = (await req.json().catch(() => ({}))) as Partial<Edit>;
  const patch: Partial<Edit> = Object.fromEntries(EDITABLE.filter((k) => k in body).map((k) => [k, body[k]]));
  if (patch.settings) patch.settings = { ...current.settings, ...patch.settings };
  // Myth vs Fact: only the questions (and their answer times) are edited here; the voice and photo files keep their
  // own route, so a path sent from the browser is never taken.
  if (patch.settings && "myth" in (body.settings ?? {})) {
    const questions = cleanQuestions((body.settings as { myth?: { questions?: unknown } }).myth?.questions);
    patch.settings.myth = { ...((current.settings as { myth?: object }).myth ?? {}), questions };
  }
  if (patch.settings && "guard" in (body.settings ?? {})) patch.settings.guard = cleanGuard((body.settings as { guard?: unknown }).guard);
  // Words put back outside the video's start or end (Cuts tab) move it, else they would be cut again.
  if (patch.settings && "segments" in (body.settings ?? {}) && !("range" in (body.settings ?? {}))) {
    const { start, end } = planned({ plan: patch.plan ?? current.plan, settings: current.settings });
    const moved = rangeForCuts(patch.settings.segments as Parameters<typeof rangeForCuts>[0], { start: start?.time ?? null, end: end?.time ?? null }, (current.settings as { range?: Parameters<typeof rangeForCuts>[2] }).range ?? null);
    if (moved) patch.settings.range = moved.range;
  }
  // A start or end set by the editor is theirs: clearing the cuts later does not undo it.
  if (patch.settings?.range && "range" in (body.settings ?? {})) patch.settings.range = { ...(patch.settings.range as object), beforeCuts: undefined };
  await updateEdit(id, patch);
  const touchesTimeline =
    "plan" in patch ||
    "speaker" in patch ||
    // The tribute names the hospital.
    ("hospital" in patch && current.kind === "guard-honour") ||
    (patch.settings && ["segments", "plate", "tidy", "extraFillers", "tightPauses", "myth", "range", "patient", "subtitles", "guard", "zooms", "textColours"].some((k) => k in (body.settings ?? {})));
  if (touchesTimeline) {
    try {
      await rebuildTimeline(id);
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 422 });
    }
  }
  // BG cut: a new framing needs a new cut-out, started now in the background (a timeline change starts it itself).
  else if (current.kind === "bg-cut" && "framing" in (body.settings ?? {})) warmCutout(id);
  return Response.json({ edit: await getEdit(id) });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/edits/[id]">) {
  await deleteEdit((await ctx.params).id);
  return new Response(null, { status: 204 });
}
