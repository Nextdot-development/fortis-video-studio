import { startDriveImport } from "@/lib/drive-import";

/** Starts downloading a Google Drive file or folder straight away (the editor clicked Import). */
export async function POST(req: Request) {
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  if (!url?.trim()) return Response.json({ error: "Paste a Google Drive link." }, { status: 400 });
  try {
    return Response.json({ import: await startDriveImport(url.trim()) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
