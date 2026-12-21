import { db, json } from "@/lib/db";

export type JobKind = "download" | "join" | "render";
export type JobStatus = "queued" | "running" | "done" | "failed";

export type Job = {
  id: string;
  kind: JobKind;
  status: JobStatus;
  edit_id: string | null;
  progress: number;
  message: string | null;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
};

export async function createJob(kind: JobKind, payload: Record<string, unknown> = {}, editId: string | null = null): Promise<Job> {
  const [job] = await (await db()).query<Job>(
    "insert into jobs (kind, payload, edit_id) values ($1, $2::text::jsonb, $3) returning *",
    [kind, json(payload), editId],
  );
  return job;
}

export async function updateJob(id: string, patch: Partial<Pick<Job, "status" | "progress" | "message" | "result">>) {
  await (await db()).query(
    `update jobs set
       status = coalesce($2, status),
       progress = coalesce($3, progress),
       message = coalesce($4, message),
       result = coalesce($5::text::jsonb, result),
       updated_at = now()
     where id = $1`,
    [id, patch.status ?? null, patch.progress ?? null, patch.message ?? null, patch.result === undefined ? null : json(patch.result)],
  );
}

export async function getJob(id: string): Promise<Job | null> {
  const [job] = await (await db()).query<Job>("select * from jobs where id = $1", [id]);
  return job ?? null;
}

export type Report = (progress: number, message?: string) => void;

/**
 * Runs work in this process without blocking the request. Progress writes are throttled.
 * Returns a promise that settles when the job ends (handy in tests).
 */
export function runJob(job: Job, work: (report: Report) => Promise<Record<string, unknown> | void>): Promise<void> {
  let last = 0;
  const report: Report = (progress, message) => {
    if (Date.now() - last < 400 && progress < 1) return;
    last = Date.now();
    void updateJob(job.id, { progress, message });
  };
  return (async () => {
    await updateJob(job.id, { status: "running", progress: 0 });
    try {
      const result = (await work(report)) ?? {};
      await updateJob(job.id, { status: "done", progress: 1, result });
    } catch (err) {
      await updateJob(job.id, { status: "failed", message: (err as Error).message.slice(0, 2000) });
    }
  })();
}

/** Jobs that were running when the app stopped can never finish, except `resumed` ones (started again). */
export async function failInterruptedJobs(resumed: string[] = []) {
  const d = await db();
  await d.query("update jobs set status = 'failed', message = 'Stopped when the app restarted', updated_at = now() where status in ('queued', 'running') and not (id = any($1::uuid[]))", [resumed]);
  await d.query(
    "update edits set status = 'failed', message = 'Stopped when the app restarted', updated_at = now() where status in ('preparing', 'rendering') and id not in (select edit_id from jobs where id = any($1::uuid[]) and edit_id is not null)",
    [resumed],
  );
}
