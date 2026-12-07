import { copyFileSync } from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { testDb } from "@/lib/db";
import { getEdit } from "@/lib/edits";
import type { Plan } from "@/lib/plan/types";
import { startEdit } from "@/lib/prepare";
import { renderEdit } from "@/lib/render";
import { dir } from "@/lib/storage";

// Scratch end-to-end run, not part of the suite: BGCUT_E2E=<folder holding raw1080.mp4> makes a BG cut film from the
// Myth vs Fact doctor (no BG cut raw recording is available), two b-roll pictures and a poster, as bgcut-film.mp4.
const SRC = process.env.BGCUT_E2E;
const ART = "fortis_assests/Myth facts/Myth facts";

it.skipIf(!SRC)("makes a BG cut film", { timeout: 1_200_000 }, async () => {
  await testDb();
  const put = async (file: string) => {
    const id = `${crypto.randomUUID()}${path.extname(file)}`;
    copyFileSync(file, path.join(await dir("uploads"), id));
    return { upload: id, name: path.basename(file) };
  };
  const slide = (number: number, from: number, to: number) => ({ number, from, to, label: null, popup: false });
  const block = (from: number, to: number, slides: ReturnType<typeof slide>[], intro = false) => ({ from, to, text: "", keywords: [], bullets: [], slides, titleCard: null, intro });
  const plan: Plan = {
    title: "Menopause", topic: null, speaker: { name: null, designation: null, regNo: null, organisation: null }, hospital: "mulund",
    start: { time: 29.9, cue: null }, end: { time: 61.2, cue: null }, cuts: [{ from: 35.6, to: 42.4 }],
    blocks: [block(30, 34.5, [slide(1, 30.5, 34)]), block(44, 52, [slide(2, 46, 51)]), block(52.2, 60, [], true)],
    mode: "table", links: [], problems: [], warnings: [],
  };
  const { edit, done } = await startEdit({
    title: "Menopause myths",
    hospital: "mulund",
    speaker: { name: "Dr Prashant Bhamare", designation: "Director & HOD - Obstetrics & Gynaecology", regNo: null, organisation: "Fortis Hiranandani Hospital, Vashi" },
    plan,
    planSource: null,
    recording: [await put(path.join(SRC!, "raw1080.mp4"))],
    brolls: [
      { slide: 1, file: await put(path.join(ART, "ChatGPT Image Jul 1, 2026, 02_40_37 PM.png")) },
      { slide: 2, file: await put(path.join(ART, "ChatGPT Image Jul 1, 2026, 12_29_44 PM.png")) },
    ],
    thumbnail: await put(path.join(ART, "ChatGPT Image Jul 1, 2026, 03_21_33 PM.png")),
    kind: "bg-cut",
  });
  await done;
  const e = (await getEdit(edit.id))!;
  const t = e.timeline as { warnings: string[]; brolls: unknown[]; strip: unknown; phrases: { words: { text: string }[]; hero: number }[]; segments: unknown[] };
  console.log("warnings", t.warnings);
  console.log("brolls", JSON.stringify(t.brolls), "strip", JSON.stringify(t.strip), "segments", JSON.stringify(t.segments));
  console.log("phrases", t.phrases.slice(0, 8).map((p) => p.words.map((w, i) => (i === p.hero ? w.text.toUpperCase() : w.text)).join(" ")));
  const t0 = Date.now();
  const out = await renderEdit(edit.id, (f, m) => m && f < 0.06 && console.log(m));
  console.log("rendered in", (Date.now() - t0) / 1000, "s");
  copyFileSync(out, path.join(SRC!, "bgcut-film.mp4"));
});
