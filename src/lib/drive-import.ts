import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { downloadDriveFile, resolveDriveLink } from "@/lib/media/drive";
import { dir } from "@/lib/storage";

/** A Google Drive link being downloaded into the uploads folder as soon as the editor clicks Import. */
export type DriveImport = {
  id: string;
  status: "downloading" | "done" | "failed" | "cancelled";
  files: { name: string; received: number; total: number | null }[];
  /** Finished files, usable as `{ upload, name }` recording references. */
  done: { upload: string; name: string }[];
  error: string | null;
};

type Job = DriveImport & { abort: AbortController; paths: string[] };

// Kept on globalThis so the job survives module reloads in development.
const jobs: Map<string, Job> = ((globalThis as { __driveImports?: Map<string, Job> }).__driveImports ??= new Map());

const view = (j: Job): DriveImport => ({ id: j.id, status: j.status, files: j.files, done: j.done, error: j.error });

/**
 * Lists the files behind the link (or each of several links, in order: a recording in parts shared one by one) and
 * starts downloading them one after another; they are joined in that order.
 */
export async function startDriveImport(url: string | string[]): Promise<DriveImport> {
  const listed = [];
  for (const u of Array.isArray(url) ? url : [url]) listed.push(...(await resolveDriveLink(u)));
  const job: Job = {
    id: randomUUID(),
    status: "downloading",
    files: listed.map((f) => ({ name: f.name, received: 0, total: null })),
    done: [],
    error: null,
    abort: new AbortController(),
    paths: [],
  };
  jobs.set(job.id, job);
  void (async () => {
    try {
      const uploads = await dir("uploads");
      for (const [i, f] of listed.entries()) {
        const temp = path.join(uploads, randomUUID());
        job.paths.push(temp);
        const got = await downloadDriveFile(
          f.id,
          temp,
          (received, total) => Object.assign(job.files[i], { received, total }),
          job.abort.signal,
        );
        const name = f.name || got.name;
        const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 8) || ".mp4";
        const upload = `${path.basename(temp)}${ext}`;
        await rename(temp, path.join(uploads, upload));
        job.paths[job.paths.length - 1] = path.join(uploads, upload);
        Object.assign(job.files[i], { name, received: got.size, total: got.size });
        job.done.push({ upload, name });
      }
      job.status = "done";
    } catch (err) {
      if (job.status === "cancelled") return;
      job.status = "failed";
      job.error = (err as Error).message;
      await Promise.all(job.paths.map((p) => rm(p, { force: true })));
    }
  })();
  return view(job);
}

export const driveImport = (id: string): DriveImport | null => {
  const j = jobs.get(id);
  return j ? view(j) : null;
};

/** Stops the download and deletes whatever arrived (the editor closed the form or chose another file). */
export async function cancelDriveImport(id: string): Promise<void> {
  const j = jobs.get(id);
  if (!j) return;
  if (j.status === "downloading") j.status = "cancelled";
  j.abort.abort();
  // Files already handed to an edit are moved out of uploads by then; only leftovers are removed.
  if (j.status !== "done") await Promise.all(j.paths.map((p) => rm(p, { force: true })));
  jobs.delete(id);
}
