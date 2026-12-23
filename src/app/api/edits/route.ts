import type { NextRequest } from "next/server";
import { listEdits } from "@/lib/edits";
import { editKind, isEditKind, isGuard, isPatientSpeaks, type EditKind } from "@/lib/edit-kinds";
import { hospitalName } from "@/lib/brand/hospitals";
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
  if (!body) return Response.json({ error: "Nothing was sent." }, { status: 400 });
  if (!Array.isArray(body.recording) || !body.recording.length || !body.recording.every(isRef)) {
    return Response.json({ error: "Add the raw recording." }, { status: 400 });
  }
  const brolls = Array.isArray(body.brolls) ? body.brolls.filter((b) => Number.isInteger(b?.slide) && isRef(b?.file)) : [];
  const kind = isEditKind(body.kind) ? body.kind : null;
  const questions = Array.isArray(body.myth?.questions) ? body.myth.questions.filter((q): q is string => typeof q === "string" && !!q.trim()).slice(0, 30) : [];
  if (kind === "myth-fact" && !questions.length) return Response.json({ error: "Add the myths, one per line." }, { status: 400 });
  const { edit } = await startEdit({
    title: (body.title?.trim() || defaultTitle(kind, body)).slice(0, 200),
    hospital: body.hospital ?? null,
    speaker: { name: null, designation: null, regNo: null, organisation: null, ...body.speaker },
    plan: body.plan ?? null,
    planSource: body.planSource ?? null,
    planPending: !body.plan && typeof body.planPending === "string" && /^https:\/\/(docs|drive)\.google\.com\//.test(body.planPending) ? body.planPending : null,
    recording: body.recording,
    brolls,
    thumbnail: isRef(body.thumbnail) ? body.thumbnail : null,
    range: readRange(body.range),
    kind,
    myth:
      kind === "myth-fact"
        ? { questions, voice: isRef(body.myth?.voice) ? body.myth.voice : null, photo: isRef(body.myth?.photo) ? body.myth.photo : null, subtitles: body.myth?.subtitles !== false, introClip: body.myth?.introClip !== false }
        : null,
    question: kind === "ask-expert" && isRef(body.question?.voice) ? { voice: body.question.voice } : null,
    guard: isGuard(kind) && Array.isArray(body.guard?.lines) ? { lines: body.guard.lines.filter((l): l is string => typeof l === "string") } : null,
  });
  return Response.json({ id: edit.id }, { status: 201 });
}

/**
 * The title is optional: without one, the edit is named by its type and the doctor ("Short · Dr Vivek Mahajan"), else by
 * the recording's file name. Never the patient's name (a patient testimonial's name is never shown).
 */
function defaultTitle(kind: EditKind | null, body: Partial<NewEdit>): string {
  const label = editKind(kind)?.label ?? "Video";
  const name = isPatientSpeaks(kind) ? null : body.speaker?.name?.trim();
  if (name) return `${label} · ${name}`;
  if (isGuard(kind) && body.hospital) return `${label} · ${hospitalName(body.hospital)}`;
  const file = body.recording?.find((r) => "name" in r && typeof r.name === "string") as { name?: string } | undefined;
  return file?.name ? `${label} · ${file.name.replace(/\.[^.]+$/, "")}` : label;
}

/** Start and end set on New edit (recording seconds, end after start); null when neither is set. */
function readRange(v: unknown): { start: number | null; end: number | null } | null {
  const r = v as { start?: unknown; end?: unknown } | null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : null);
  const start = num(r?.start);
  const end = num(r?.end);
  if (start === null && end === null) return null;
  return start !== null && end !== null && end <= start + 0.5 ? null : { start, end };
}
