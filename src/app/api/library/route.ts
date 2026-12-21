import { deleteStoredFiles, listStoredFiles, renameStoredFile } from "@/lib/library";

/** Every file the studio keeps, by category (the Uploads page). */
export async function GET() {
  return Response.json(await listStoredFiles());
}

/**
 * Deletes files and takes each off whatever uses it: `?file=` one file (its path inside storage, as listed), or a
 * body `{ files: [...] }` for several. Answers with the list as it is now, and any file that could not be deleted.
 */
export async function DELETE(req: Request) {
  const one = new URL(req.url).searchParams.get("file");
  const body = one ? null : ((await req.json().catch(() => null)) as { files?: unknown } | null);
  const files = one ? [one] : Array.isArray(body?.files) ? body.files.filter((f): f is string => typeof f === "string") : [];
  if (!files.length) return Response.json({ error: "Say which files." }, { status: 400 });
  const { deleted, failed } = await deleteStoredFiles(files);
  const list = await listStoredFiles();
  if (one && failed.length) return Response.json({ error: failed[0].error, ...list }, { status: 409 });
  return Response.json({ ...list, deleted, failed });
}

/** Renames a file (`{ file, name }`); answers with the list as it is now. */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as { file?: unknown; name?: unknown } | null;
  if (typeof body?.file !== "string" || typeof body.name !== "string") return Response.json({ error: "Say which file and its new name." }, { status: 400 });
  try {
    const name = await renameStoredFile(body.file, body.name);
    return Response.json({ name, ...(await listStoredFiles()) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
}
