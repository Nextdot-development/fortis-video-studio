export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { db } = await import("@/lib/db");
  const { failInterruptedJobs } = await import("@/lib/jobs");
  const { cleanupPartials } = await import("@/lib/uploads");
  await db();
  const { firstCopy, startSync } = await import("@/lib/db/sync");
  await firstCopy();
  // New edits that were waiting for the internet (or downloading) carry on; other interrupted work is failed.
  const { resumeWaitingEdits } = await import("@/lib/prepare");
  await failInterruptedJobs(await resumeWaitingEdits().catch(() => []));
  await cleanupPartials();
  // The online copy of the database (Supabase) is kept up to date in the background; the app never waits for it.
  startSync();
}
