import type { NextRequest } from "next/server";
import { listEdits } from "@/lib/edits";
import { isEditKind } from "@/lib/edit-kinds";
import { startEdit, type FileRef, type NewEdit } from "@/lib/prepare";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  return Response.json({ edits: await listEdits({ q: p.get("q") ?? undefined, status: p.get("status") ?? undefined }) });
}

const isRef = (r: unknown): r is FileRef =>
  !!r && typeof r === "object" &&
  (("upload" in r && typeof r.upload === "string") || ("driveUrl" in r && typeof r.driveUrl === "string"));

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Partial<NewEdit> | null;
  if (!body?.title?.trim()) return Response.json({ error: "Give the edit a title." }, { status: 400 });
  if (!Array.isArray(body.recording) || !body.recording.length || !body.recording.every(isRef)) {
    return Response.json({ error: "Add the raw recording." }, { status: 400 });
  }
  const brolls = Array.isArray(body.brolls) ? body.brolls.filter((b) => Number.isInteger(b?.slide) && isRef(b?.file)) : [];
  const kind = isEditKind(body.kind) ? body.kind : null;
  const questions = Array.isArray(body.myth?.questions) ? body.myth.questions.filter((q): q is string => typeof q === "string" && !!q.trim()).slice(0, 30) : [];
  if (kind === "myth-fact" && !questions.length) return Response.json({ error: "Add the myths, one per line." }, { status: 400 });
  const { edit } = await startEdit({
    title: body.title.trim().slice(0, 200),
    hospital: body.hospital ?? null,
    speaker: { name: null, designation: null, regNo: null, organisation: null, ...body.speaker },
    plan: body.plan ?? null,
    planSource: body.planSource ?? null,
    recording: body.recording,
    brolls,
    thumbnail: isRef(body.thumbnail) ? body.thumbnail : null,
    kind,
    myth:
      kind === "myth-fact"
        ? { questions, voice: isRef(body.myth?.voice) ? body.myth.voice : null, photo: isRef(body.myth?.photo) ? body.myth.photo : null }
        : null,
  });
  return Response.json({ id: edit.id }, { status: 201 });
}
