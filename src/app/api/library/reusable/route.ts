import { reusableFiles, storedFrame } from "@/lib/stored";

/** `?kind=recording|broll`: files already in the studio that can be used again; `?frame=<id>`: a small picture of one. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const frame = q.get("frame");
  if (frame !== null) {
    try {
      return new Response(new Uint8Array(await storedFrame(frame)), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
    } catch {
      return Response.json({ error: "There is no picture of this file." }, { status: 404 });
    }
  }
  return Response.json({ files: await reusableFiles(q.get("kind") === "recording" ? "recording" : "broll") });
}
