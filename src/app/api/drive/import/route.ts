import { startDriveImport } from "@/lib/drive-import";
import { isOffline } from "@/lib/net";

/**
 * Starts downloading Google Drive files straight away (the editor clicked Download): `{ url }` for one file or folder,
 * or `{ urls }` for several links, joined in that order.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { url?: unknown; urls?: unknown };
  const urls = (Array.isArray(body.urls) ? body.urls : [body.url]).filter((u): u is string => typeof u === "string" && !!u.trim()).map((u) => u.trim()).slice(0, 20);
  if (!urls.length) return Response.json({ error: "Paste a Google Drive link." }, { status: 400 });
  try {
    return Response.json({ import: await startDriveImport(urls) });
  } catch (err) {
    if (isOffline(err)) return Response.json({ error: "No internet connection. Create the edit with the link: its files download by themselves once the computer is back online." }, { status: 503 });
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
