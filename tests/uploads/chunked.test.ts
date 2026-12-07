import { existsSync } from "node:fs";
import { readFile, readdir, utimes } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { config } from "@/lib/config";
import { dir, partialPaths } from "@/lib/storage";
import { UploadError, cancelUpload, cleanupPartials, completeUpload, startUpload, uploadStatus, writeChunk } from "@/lib/uploads";
import * as initRoute from "@/app/api/uploads/route";
import * as chunkRoute from "@/app/api/uploads/[id]/route";
import * as completeRoute from "@/app/api/uploads/[id]/complete/route";

const video = (size: number) => ({ name: "camera.MP4", size, mime: "video/mp4", kind: "recording" });
const rejects = async (p: Promise<unknown>, status: number) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(UploadError);
  expect((err as UploadError).status).toBe(status);
  return err as UploadError;
};

afterEach(() => {
  delete process.env.STUDIO_PASSWORD;
});

describe("chunked upload store", () => {
  it("assembles a file sent in several chunks, byte for byte", async () => {
    const data = randomBytes(3 * 1024 * 1024 + 123);
    const { uploadId, chunkSize } = await startUpload(video(data.length));
    expect(chunkSize).toBe(config.uploadChunkBytes);
    const cuts = [0, 1_000_000, 2_500_000, data.length];
    for (let i = 0; i < cuts.length - 1; i++) {
      const r = await writeChunk(uploadId, cuts[i], Readable.from([data.subarray(cuts[i], cuts[i + 1])]));
      expect(r.received).toBe(cuts[i + 1]);
    }
    const done = await completeUpload(uploadId);
    expect(done.name).toBe("camera.MP4");
    expect(done.upload).toMatch(/^[0-9a-f-]{36}\.mp4$/);
    expect((await readFile(path.join(await dir("uploads"), done.upload))).equals(data)).toBe(true);
    const { state, data: part } = await partialPaths(uploadId);
    expect(existsSync(state) || existsSync(part)).toBe(false);
  });

  it("answers a wrong offset with 409 and the current position, then resumes", async () => {
    const data = randomBytes(300_000);
    const { uploadId } = await startUpload(video(data.length));
    await writeChunk(uploadId, 0, Readable.from([data.subarray(0, 100_000)]));
    // Chunk 2 went missing; chunk 3 arrives.
    const err = await rejects(writeChunk(uploadId, 200_000, Readable.from([data.subarray(200_000)])), 409);
    expect(err.received).toBe(100_000);
    expect(await uploadStatus(uploadId)).toEqual({ received: 100_000, size: 300_000 });
    await writeChunk(uploadId, 100_000, Readable.from([data.subarray(100_000, 200_000)]));
    await writeChunk(uploadId, 200_000, Readable.from([data.subarray(200_000)]));
    const done = await completeUpload(uploadId);
    expect((await readFile(path.join(await dir("uploads"), done.upload))).equals(data)).toBe(true);
  });

  it("keeps what arrived when the connection drops mid-chunk", async () => {
    const data = randomBytes(200_000);
    const { uploadId } = await startUpload(video(data.length));
    const dropping = new Readable({
      read() {
        this.push(data.subarray(0, 64_000));
        this.destroy(new Error("socket hang up"));
      },
    });
    await rejects(writeChunk(uploadId, 0, dropping), 400);
    const { received } = await uploadStatus(uploadId);
    expect(received).toBeLessThanOrEqual(64_000);
    await writeChunk(uploadId, received, Readable.from([data.subarray(received)]));
    const done = await completeUpload(uploadId);
    expect((await readFile(path.join(await dir("uploads"), done.upload))).equals(data)).toBe(true);
  });

  it("refuses a chunk larger than what is left, and rolls it back", async () => {
    const { uploadId } = await startUpload(video(1000));
    await rejects(writeChunk(uploadId, 0, Readable.from([randomBytes(5000)])), 413);
    expect((await uploadStatus(uploadId)).received).toBe(0);
    expect((await readFile((await partialPaths(uploadId)).data)).length).toBe(0);
  });

  it("will not complete while bytes are missing", async () => {
    const { uploadId } = await startUpload(video(10_000));
    await writeChunk(uploadId, 0, Readable.from([randomBytes(4000)]));
    const err = await rejects(completeUpload(uploadId), 409);
    expect(err.received).toBe(4000);
  });

  it("cancel deletes the partial files", async () => {
    const { uploadId } = await startUpload(video(10_000));
    await writeChunk(uploadId, 0, Readable.from([randomBytes(4000)]));
    await cancelUpload(uploadId);
    const { state, data } = await partialPaths(uploadId);
    expect(existsSync(state) || existsSync(data)).toBe(false);
    await rejects(uploadStatus(uploadId), 404);
  });

  it("rejects upload ids that are not UUIDs", async () => {
    for (const bad of ["../../secret", "abc", "0000", `${crypto.randomUUID()}/../x`]) {
      await rejects(uploadStatus(bad), 400);
      await rejects(cancelUpload(bad), 400);
    }
  });

  it("checks size and type when starting", async () => {
    await rejects(startUpload(video(config.maxUploadBytes + 1)), 413);
    await rejects(startUpload({ name: "notes.pdf", size: 10, mime: "application/pdf" }), 415);
    await rejects(startUpload({ name: "x.mp4", size: 0, mime: "video/mp4" }), 400);
    expect((await startUpload({ name: "CLIP.MXF", size: 10, mime: "" })).uploadId).toBeTruthy();
    expect((await startUpload({ name: "Paralucent-Bold.otf", size: 10, mime: "application/octet-stream" })).uploadId).toBeTruthy();
    await rejects(startUpload({ name: "font.woff", size: 10, mime: "font/woff", kind: "font" }), 415);
  });

  it("rejects a 'font' that is not a font", async () => {
    const junk = randomBytes(2000);
    const { uploadId } = await startUpload({ name: "Fake.ttf", size: junk.length, mime: "font/ttf", kind: "font" });
    await writeChunk(uploadId, 0, Readable.from([junk]));
    await rejects(completeUpload(uploadId), 415);
  });

  it("deletes unfinished uploads older than 24 hours", async () => {
    const old = await startUpload(video(100));
    const fresh = await startUpload(video(100));
    const dayAgo = new Date(Date.now() - 25 * 3600 * 1000);
    for (const p of Object.values(await partialPaths(old.uploadId))) await utimes(p, dayAgo, dayAgo);
    expect(await cleanupPartials()).toBeGreaterThanOrEqual(1);
    const left = await readdir(await dir("partial"));
    expect(left.some((f) => f.startsWith(old.uploadId))).toBe(false);
    expect(left.some((f) => f.startsWith(fresh.uploadId))).toBe(true);
  });
});

describe("upload routes", () => {
  const req = (url: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) => new NextRequest(`http://localhost${url}`, init);
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

  it("init → raw chunks → complete, as the browser does it", async () => {
    const data = randomBytes(250_000);
    const init = await initRoute.POST(req("/api/uploads", { method: "POST", body: JSON.stringify(video(data.length)) }));
    expect(init.status).toBe(201);
    const { uploadId } = await init.json();
    const a = await chunkRoute.PUT(req(`/api/uploads/${uploadId}?offset=0`, { method: "PUT", body: data.subarray(0, 100_000) }), ctx(uploadId));
    expect(await a.json()).toEqual({ received: 100_000 });
    const wrong = await chunkRoute.PUT(req(`/api/uploads/${uploadId}?offset=0`, { method: "PUT", body: data.subarray(0, 10) }), ctx(uploadId));
    expect(wrong.status).toBe(409);
    expect((await wrong.json()).received).toBe(100_000);
    await chunkRoute.PUT(req(`/api/uploads/${uploadId}?offset=100000`, { method: "PUT", body: data.subarray(100_000) }), ctx(uploadId));
    const status = await chunkRoute.GET(req(`/api/uploads/${uploadId}`), ctx(uploadId));
    expect(await status.json()).toEqual({ received: 250_000, size: 250_000 });
    const done = await completeRoute.POST(req(`/api/uploads/${uploadId}/complete`, { method: "POST" }), ctx(uploadId));
    expect(done.status).toBe(200);
    expect((await done.json()).name).toBe("camera.MP4");
  });

  it("rejects a bad upload id and requires sign-in when a password is set", async () => {
    const bad = await chunkRoute.GET(req("/api/uploads/not-a-uuid"), ctx("not-a-uuid"));
    expect(bad.status).toBe(400);
    process.env.STUDIO_PASSWORD = "secret";
    const res = await initRoute.POST(req("/api/uploads", { method: "POST", body: JSON.stringify(video(10)) }));
    expect(res.status).toBe(401);
  });
});
