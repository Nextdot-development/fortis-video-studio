import { getEdit, updateEdit } from "@/lib/edits";
import { isLanguage, whisperAvailable } from "@/lib/media/transcribe";
import { alignAvailable, alignWords } from "@/lib/media/align";
import type { Word } from "@/lib/media/transcribe";
import { defaultTimeline, nativeTranscript, rebuildTimeline, recordingTranscript } from "@/lib/render";
import { captionWordsOf, replaceLine, withSubtitleLanguage } from "@/lib/transcript-edit";
import { isPatientSpeaks } from "@/lib/edit-kinds";
import { nativeAvailable } from "@/lib/media/native";
import { patientSettings } from "@/lib/patient";
import { isSubtitleLanguage, languageName, subtitleLanguageOf } from "@/lib/subtitle-language";

/**
 * Transcribes the edit's recording (if not done yet, or again with `?again=1`) and rebuilds the timeline: text
 * panels line up with the spoken words and the speech is tidied. `?language=en|hi`: what is spoken, when the editor says
 * so; else it is found.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/edits/[id]/transcript">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.recording) return Response.json({ error: "Not found" }, { status: 404 });
  if (!edit.recording.path && !edit.recording.transcript) return Response.json({ error: "The raw recording has been deleted, so it can’t be transcribed." }, { status: 409 });
  const query = new URL(req.url).searchParams;
  const subtitles = query.get("subtitles");
  if (subtitles !== null) return setSubtitleLanguage(edit, subtitles);
  // `?spoken=hi|mr`: what is said, written in Hindi or Marathi beside its English (Cuts tab). Only to read and cut by:
  // the film's subtitles are always the English.
  const spoken = query.get("spoken");
  if (spoken === "hi" || spoken === "mr") {
    if (!nativeAvailable(spoken) && !edit.recording.analysis?.native?.[spoken])
      return Response.json({ error: `The ${languageName(spoken)} speech model is not installed on this computer.` }, { status: 409 });
    try {
      await nativeTranscript(edit.recording, spoken);
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 422 });
    }
    return Response.json({ ok: true });
  }
  if (!whisperAvailable()) return Response.json({ error: "whisper.cpp is not installed on this computer (tools/whisper)." }, { status: 409 });
  const again = query.get("again") === "1";
  const language = isLanguage(query.get("language")) ? (query.get("language") as "en" | "hi" | "mr") : null;
  if (again && !edit.recording.path) return Response.json({ error: "The raw recording has been deleted, so it can’t be transcribed again." }, { status: 409 });
  const words = await recordingTranscript(edit.recording, undefined, again, language);
  if (!words) return Response.json({ error: "The recording could not be transcribed. Try again." }, { status: 500 });
  // Lines corrected by hand belonged to the old words.
  if (again && subtitleLanguageOf(edit.settings) === "en" && edit.settings?.captions) {
    const { captions: _old, ...settings } = edit.settings;
    void _old;
    await updateEdit(id, { settings });
  }
  const fresh = (await getEdit(id))!;
  if (fresh.status !== "rendering") await updateEdit(id, { timeline: await defaultTimeline(fresh) });
  return Response.json({ edit: await getEdit(id) });
}

/**
 * `?subtitles=en|hi|mr`: the language of the subtitles. Hindi and Marathi are written from the recording the first time
 * (minutes, on this computer) and kept; corrected lines are kept for each language.
 */
async function setSubtitleLanguage(edit: NonNullable<Awaited<ReturnType<typeof getEdit>>>, language: string) {
  const rec = edit.recording!;
  // Subtitles are always English (2026-12-18, the user's rule): only a way back to English remains.
  if (!isSubtitleLanguage(language) || language !== "en") return Response.json({ error: "Subtitles are always in English." }, { status: 400 });
  if (edit.status === "rendering" || edit.status === "preparing") return Response.json({ error: "Wait until the edit is ready, then change the language." }, { status: 409 });
  if (language !== "en") {
    // Their name is found and taken out of the subtitles in English letters only.
    if (isPatientSpeaks(edit.kind) && !(edit.kind === "testimonial-long" && patientSettings(edit.settings).show))
      return Response.json({ error: "This patient is kept private: their name can only be taken out of English subtitles." }, { status: 409 });
    if (!nativeAvailable(language) && !rec.analysis?.native?.[language])
      return Response.json({ error: `The ${languageName(language)} speech model is not installed on this computer.` }, { status: 409 });
    try {
      await nativeTranscript(rec, language);
    } catch (err) {
      return Response.json({ error: (err as Error).message }, { status: 422 });
    }
  } else if (rec.transcript?.some((w) => w.lang) && rec.path) {
    // The transcript itself was Marathi: written in English again, as well as that goes.
    if (!(await recordingTranscript(rec, undefined, true))) return Response.json({ error: "The recording could not be transcribed. Try again." }, { status: 500 });
  }
  const fresh = (await getEdit(edit.id))!;
  if (fresh.status === "rendering") return Response.json({ error: "The film is being made. Choose the language again when it is done." }, { status: 409 });
  await updateEdit(edit.id, { settings: withSubtitleLanguage(fresh.settings ?? {}, language) });
  await rebuildTimeline(edit.id);
  return Response.json({ edit: await getEdit(edit.id) });
}

/**
 * Corrects one line of the captions (BG cut): `{ first, count, text }` replaces words `first` … `first + count − 1`
 * of the captions with `text` as typed. The edit keeps its own corrected copy (`settings.captions`); each word's start
 * is then lined up with the sound again, so the captions stay in time with the doctor.
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/edits/[id]/transcript">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit?.recording) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering") return Response.json({ error: "The film is being made. Edit the captions when it is done." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { first?: unknown; count?: unknown; text?: unknown } | null;
  if (!body || typeof body.text !== "string" || body.text.length > 2000) return Response.json({ error: "Give the line's new text." }, { status: 400 });
  const words = captionWordsOf(edit.settings, edit.recording.transcript);
  if (!words?.length) return Response.json({ error: "There is no transcript yet." }, { status: 409 });
  let next: Word[];
  try {
    next = replaceLine(words, Number(body.first), Number(body.count), body.text);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
  // Lined up with the sound when the recording is still here (else the shared-out times are kept).
  if (edit.recording.path && alignAvailable()) next = await alignWords(edit.recording.path, next).catch(() => next);
  await updateEdit(id, { settings: { ...withSubtitleLanguage(edit.settings ?? {}, "en"), captions: next } });
  await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}

/** Back to the captions as transcribed: the edit's corrections are dropped. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/edits/[id]/transcript">) {
  const { id } = await ctx.params;
  const edit = await getEdit(id);
  if (!edit) return Response.json({ error: "Not found" }, { status: 404 });
  if (edit.status === "rendering") return Response.json({ error: "The film is being made. Try again when it is done." }, { status: 409 });
  const { captions: _dropped, ...settings } = edit.settings ?? {};
  void _dropped;
  await updateEdit(id, { settings });
  await rebuildTimeline(id);
  return Response.json({ edit: await getEdit(id) });
}
