export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { db } = await import("@/lib/db");
  const { failInterruptedJobs } = await import("@/lib/jobs");
  const { cleanupPartials } = await import("@/lib/uploads");
  await db();
  await failInterruptedJobs();
  await cleanupPartials();
}
