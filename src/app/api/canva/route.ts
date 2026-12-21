import { canvaPages } from "@/lib/canva-import";
import type { FileRef } from "@/lib/prepare";

/**
 * Unpacks a Canva download (`{ file: { upload, name } | { driveUrl } }`, a zip of one MP4 per page) for New edit: its
 * pages in order, each as an upload; still pages as pictures.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { file?: FileRef } | null;
  if (!body?.file) return Response.json({ error: "Give the Canva download (a zip)." }, { status: 400 });
  try {
    return Response.json({ pages: await canvaPages(body.file) });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
