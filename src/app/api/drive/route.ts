import { resolveDriveLink } from "@/lib/media/drive";
import { isOffline } from "@/lib/net";

/** Lists the files behind a Drive link so the form can show what will be downloaded (`deep`: inside subfolders too). */
export async function POST(req: Request) {
  const { url, deep } = (await req.json().catch(() => ({}))) as { url?: string; deep?: boolean };
  if (!url) return Response.json({ error: "Paste a Google Drive link." }, { status: 400 });
  try {
    return Response.json({ files: await resolveDriveLink(url, { deep: !!deep }) });
  } catch (err) {
    // Offline: the link is taken as it is and its files are downloaded once the internet is back.
    if (isOffline(err)) return Response.json({ files: [], offline: true });
    return Response.json({ error: (err as Error).message }, { status: 422 });
  }
}
