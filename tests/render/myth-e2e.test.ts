import { copyFileSync } from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { testDb } from "@/lib/db";
import { getEdit, updateEdit } from "@/lib/edits";
import { startEdit } from "@/lib/prepare";
import { rebuildTimeline, renderEdit } from "@/lib/render";
import { dir } from "@/lib/storage";

// Scratch end-to-end run, not part of the suite: MYTH_E2E=<folder holding raw1080.mp4 and vo.mpeg> makes a whole
// Myth vs Fact film from the template's raw recording and question voice, and leaves it there as myth-film.mp4.
const SRC = process.env.MYTH_E2E;
const QUESTIONS = [
  "Menopause symptoms don't need treatment.",
  "Menopause happens soon after turning 40.",
  "Menopause affects only the reproductive system.",
  "Mood swings during menopause are just emotional weakness.",
  "Menopause starts only after periods completely stop.",
  "Bleeding after menopause is common.",
  "Calcium supplements should be started only after menopause.",
];

it.skipIf(!SRC)("makes a Myth vs Fact film", { timeout: 1_200_000 }, async () => {
  await testDb();
  const put = async (file: string) => {
    const id = `${crypto.randomUUID()}${path.extname(file)}`;
    copyFileSync(path.join(SRC!, file), path.join(await dir("uploads"), id));
    return { upload: id, name: file };
  };
  const t0 = Date.now();
  const { edit, done } = await startEdit({
    title: "Menopause myths",
    hospital: "vashi",
    speaker: { name: "Dr Prashant Bhamare", designation: "Director & HOD- Obstetrics & Gynaecology", regNo: "69699", organisation: "Fortis Hiranandani Hospital, Vashi" },
    plan: null,
    planSource: null,
    recording: [await put("raw1080.mp4")],
    brolls: [],
    kind: "myth-fact",
    myth: { questions: QUESTIONS, voice: await put("vo.mpeg"), photo: null },
  });
  await done;
  console.log("prepared in", (Date.now() - t0) / 1000, "s");
  let e = (await getEdit(edit.id))!;
  console.log("status", e.status, e.message, "format", e.format);
  console.log("warnings before", (e.timeline as { warnings: string[] }).warnings);
  // The answers the transcript cannot place (the doctor paraphrased the myth), set by hand as an editor would.
  const hand: Record<number, { from: number; to: number }> = { 1: { from: 42.5, to: 60.0 }, 5: { from: 145.6, to: 154.9 }, 6: { from: 163.2, to: 166.7 } };
  await updateEdit(edit.id, { settings: { ...e.settings, myth: { ...(e.settings as { myth: object }).myth, questions: QUESTIONS.map((text, i) => ({ text, answer: hand[i] ?? null })) } } });
  const t = (await rebuildTimeline(edit.id))!;
  console.log("warnings", t.warnings);
  console.log("cards", JSON.stringify(t.myth?.cards.map((c) => ({ kind: c.kind, at: c.at, length: c.length, ...(c.kind === "question" ? { i: c.index, voice: c.voice } : {}) }))));
  console.log("duration", t.duration, "captions", t.captions?.length, "first", t.captions?.slice(0, 4));
  const t1 = Date.now();
  const out = await renderEdit(edit.id, () => {});
  console.log("rendered in", (Date.now() - t1) / 1000, "s");
  copyFileSync(out, path.join(SRC!, "myth-film.mp4"));
  e = (await getEdit(edit.id))!;
});
