import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { testDb } from "@/lib/db";
import { getEdit, listEdits, markFilmDownloaded, deleteEdit, updateEdit } from "@/lib/edits";
import { parseFolderListing } from "@/lib/media/drive";
import { startEdit, type NewEdit } from "@/lib/prepare";
import { dir } from "@/lib/storage";
import { makeClip } from "../helpers/clips";

const speaker = { name: "Dr Test", designation: "Consultant", regNo: null, organisation: "Fortis Hospital, Kalyan" };

/** Puts a generated clip into storage/uploads, as the upload route would. */
async function upload(name: string, opts: Parameters<typeof makeClip>[1] = {}) {
  const id = `${crypto.randomUUID()}${path.extname(name)}`;
  await makeClip(path.join(await dir("uploads"), id), opts);
  return { upload: id, name };
}

const base = (over: Partial<NewEdit>): NewEdit => ({
  title: "Test edit",
  hospital: "kalyan",
  speaker,
  plan: null,
  planSource: null,
  recording: [],
  brolls: [],
  ...over,
});

beforeEach(async () => {
  await testDb();
});

describe("startEdit", () => {
  it("joins parts in order, picks the format from the shape and files b-roll", { timeout: 300_000 }, async () => {
    const p1 = await upload("part1.mp4", { width: 180, height: 320, seconds: 1 });
    const p2 = await upload("part2.mp4", { width: 180, height: 320, seconds: 2 });
    const clip = await upload("broll.mp4", { seconds: 1 });
    const { edit, done } = await startEdit(base({ recording: [p1, p2], brolls: [{ slide: 1, file: clip }] }));
    expect(edit.status).toBe("preparing");
    await done;

    const e = (await getEdit(edit.id))!;
    expect(e.status).toBe("review");
    expect(e.format).toBe("short");
    expect(e.recording?.duration).toBeCloseTo(3, 0);
    expect(e.recording?.original_name).toBe("part1.mp4 + part2.mp4");
    expect(existsSync(e.recording!.path!)).toBe(true);
    const uploads = await dir("uploads");
    expect(existsSync(path.join(uploads, p1.upload)) || existsSync(path.join(uploads, p2.upload))).toBe(false);
    expect(e.brolls).toMatchObject([{ slide: 1, kind: "video", original_name: "broll.mp4" }]);
  });

  it("keeps the type chosen on New edit, and its shape wins over the recording's", { timeout: 300_000 }, async () => {
    // A landscape recording made into Myth vs Fact: a Short (9:16), framed from the wide picture.
    const { edit, done } = await startEdit(base({ kind: "myth-fact", recording: [await upload("wide.mp4", { width: 320, height: 180, seconds: 1 })] }));
    await done;
    const e = (await getEdit(edit.id))!;
    expect(e.kind).toBe("myth-fact");
    expect(e.format).toBe("short");
    expect((await listEdits()).find((x) => x.id === edit.id)?.kind).toBe("myth-fact");
    // A patient testimonial is a Short too (its sample is 9:16), whatever the recording's shape.
    const t = await startEdit(base({ kind: "testimonial", recording: [await upload("wide2.mp4", { width: 320, height: 180, seconds: 1 })] }));
    await t.done;
    expect((await getEdit(t.edit.id))!.format).toBe("short");
    // No type given (older edits): the recording's shape decides.
    const old = await startEdit(base({ recording: [await upload("wide3.mp4", { width: 320, height: 180, seconds: 1 })] }));
    await old.done;
    expect((await getEdit(old.edit.id))!.format).toBe("long");
  });

  it("keeps a Myth vs Fact edit's myths and its question voice, and refuses a voice that is not sound", async () => {
    const { ffmpeg } = await import("@/lib/media/ffmpeg");
    const { setMythFile } = await import("@/lib/prepare");
    const voiceId = `${crypto.randomUUID()}.wav`;
    await ffmpeg(["-f", "lavfi", "-i", "sine=f=500:d=2", path.join(await dir("uploads"), voiceId)]);
    const { edit, done } = await startEdit(
      base({
        kind: "myth-fact",
        recording: [await upload("wide.mp4", { width: 320, height: 180, seconds: 1 })],
        myth: { questions: ["  Is infertility caused only by hormonal imbalances?  ", "", "Painful periods normal after the age of 30?"], voice: { upload: voiceId, name: "voice.wav" } },
      }),
    );
    await done;
    const e = (await getEdit(edit.id))!;
    const myth = (e.settings as { myth: { questions: { text: string }[]; voice: string } }).myth;
    expect(myth.questions.map((q) => q.text)).toEqual(["Is infertility caused only by hormonal imbalances?", "Painful periods normal after the age of 30?"]);
    expect(existsSync(myth.voice)).toBe(true);
    // A test tone has no real speech: the editor is told to set the answers by hand.
    expect((e.timeline as { warnings: string[] }).warnings.some((w) => /no transcript|was not found in the recording/.test(w))).toBe(true);

    await expect(setMythFile(edit.id, "voice", await upload("clip.mp4", { seconds: 2, audio: false }))).rejects.toThrow(/must be a sound file/);
    expect((await getEdit(edit.id))!.settings).toMatchObject({ myth: { voice: myth.voice } });
    await deleteEdit(edit.id);
    expect(existsSync(myth.voice)).toBe(false);
  });

  it("marks the edit failed with a readable message when the upload is missing", async () => {
    const { edit, done } = await startEdit(base({ recording: [{ upload: `${crypto.randomUUID()}.mp4`, name: "gone.mp4" }] }));
    await done;
    const e = (await getEdit(edit.id))!;
    expect(e.status).toBe("failed");
    expect(e.message).toBe("The uploaded file is missing. Upload it again.");
  });

  it("rejects upload ids that try to leave the uploads folder", async () => {
    const { edit, done } = await startEdit(base({ recording: [{ upload: "../../secret.txt", name: "x" }] }));
    await done;
    expect((await getEdit(edit.id))!.message).toBe("Unknown upload");
  });
});

describe("raw recordings are deleted only with their last edit", () => {
  it("keeps the file when films are downloaded", async () => {
    const { edit: a, done } = await startEdit(base({ recording: [await upload("raw.mp4")] }));
    await done;
    const rec = (await getEdit(a.id))!.recording!;
    const { edit: b } = await startEdit(base({ recording: [] }));
    await updateEdit(b.id, { recording_id: rec.id });

    await markFilmDownloaded(a.id);
    await markFilmDownloaded(b.id);
    expect(existsSync(rec.path!)).toBe(true);
    expect((await getEdit(a.id))!.recording?.deleted_at).toBeNull();
    expect((await getEdit(a.id))!.film_downloaded_at).not.toBeNull();
    // Deleting one of two edits that share it keeps it too.
    await deleteEdit(a.id);
    expect(existsSync(rec.path!)).toBe(true);
    await deleteEdit(b.id);
    expect(existsSync(rec.path!)).toBe(false);
  });

  it("deletes the raw file when its only edit is deleted", async () => {
    const { edit, done } = await startEdit(base({ recording: [await upload("raw.mp4")] }));
    await done;
    const rec = (await getEdit(edit.id))!.recording!;
    await deleteEdit(edit.id);
    expect(existsSync(rec.path!)).toBe(false);
    expect(await getEdit(edit.id)).toBeNull();
  });
});

describe("listEdits", () => {
  it("searches title and speaker and filters by status", async () => {
    await startEdit(base({ title: "Liver donation", recording: [] }));
    await startEdit(base({ title: "Blood pressure", speaker: { ...speaker, name: "Dr Vivek" }, recording: [] }));
    expect((await listEdits({ q: "liver" })).map((e) => e.title)).toEqual(["Liver donation"]);
    expect((await listEdits({ q: "vivek" })).map((e) => e.title)).toEqual(["Blood pressure"]);
    expect(await listEdits({ status: "done" })).toEqual([]);
  });
});

describe("Drive folder listing", () => {
  it("reads file ids and names in name order", () => {
    const html = `<div class="flip-entry" id="entry-B2"><a href="x"><div class="flip-entry-title">Part 10.MP4</div></a></div>
      <div class="flip-entry" id="entry-A1"><a href="x"><div class="flip-entry-title">Part 2 &amp; more.MP4</div></a></div>`;
    expect(parseFolderListing(html)).toEqual([
      { id: "A1", name: "Part 2 & more.MP4" },
      { id: "B2", name: "Part 10.MP4" },
    ]);
  });
});

describe("thumbnail (optional)", () => {
  it("takes an image, refuses a video, and deletes the file when removed or replaced", async () => {
    const { existsSync } = await import("node:fs");
    const { ffmpeg } = await import("@/lib/media/ffmpeg");
    const { clearThumbnail, setThumbnail } = await import("@/lib/prepare");
    const image = async () => {
      const id = `${crypto.randomUUID()}.jpg`;
      await ffmpeg(["-f", "lavfi", "-i", "color=c=green:s=320x180", "-frames:v", "1", path.join(await dir("uploads"), id)]);
      return { upload: id, name: "thumb.jpg" };
    };
    const { edit, done } = await startEdit(base({ recording: [await upload("raw.mp4")] }));
    await done;
    expect((await getEdit(edit.id))!.thumbnail_path).toBeNull();

    await expect(setThumbnail(edit.id, await upload("clip.mp4", { seconds: 2 }))).rejects.toThrow(/must be an image/);
    await setThumbnail(edit.id, await image());
    const first = (await getEdit(edit.id))!.thumbnail_path!;
    expect(existsSync(first)).toBe(true);

    await setThumbnail(edit.id, await image());
    const second = (await getEdit(edit.id))!.thumbnail_path!;
    expect(second).not.toBe(first);
    expect(existsSync(first)).toBe(false);

    await clearThumbnail(edit.id);
    expect((await getEdit(edit.id))!.thumbnail_path).toBeNull();
    expect(existsSync(second)).toBe(false);
  });
});
