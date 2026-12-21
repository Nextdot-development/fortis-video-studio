import { syncNow, syncState } from "@/lib/db/sync";

/** Whether the online copy of the database is up to date, and how many changes made here are waiting for it. */
export async function GET() {
  return Response.json(await syncState());
}

/** Tries the online copy now (the "Sync now" button). */
export async function POST() {
  return Response.json(await syncNow());
}
