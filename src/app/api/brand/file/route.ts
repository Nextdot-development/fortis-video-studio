import path from "node:path";
import { BRAND_DIR } from "@/lib/brand/assets";
import { streamFile } from "@/lib/http";

/** Serves a file from the brand folder for previews (`?path=logos/kalyan.png`). */
export async function GET(req: Request) {
  const rel = new URL(req.url).searchParams.get("path") ?? "";
  const file = path.resolve(BRAND_DIR, rel);
  if (!rel || path.relative(BRAND_DIR, file).startsWith("..") || path.isAbsolute(path.relative(BRAND_DIR, file))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return streamFile(req, file);
}
