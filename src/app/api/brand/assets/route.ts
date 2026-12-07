import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_DIR } from "@/lib/brand/assets";
import { HOSPITALS } from "@/lib/brand/hospitals";
import { probe } from "@/lib/media/probe";
import { uploadPath } from "@/lib/prepare";
import opentype from "opentype.js";
import { clearFontCache } from "@/lib/render/fonts";

type Body = { kind?: "logo" | "endShort" | "endLong" | "font"; hospital?: string; upload?: string; name?: string };

/** Replaces a hospital's logo or end screen, or adds a font. The file arrives through /api/uploads first. */
export async function POST(req: Request) {
  const body = ((await req.json().catch(() => ({}))) as Body) ?? {};
  if (!body.upload || !body.kind) return Response.json({ error: "Upload a file first." }, { status: 400 });
  let src: string;
  try {
    src = await uploadPath(body.upload);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
  const manifestFile = path.join(BRAND_DIR, "manifest.json");
  if (!existsSync(manifestFile)) return Response.json({ error: "Run `npm run brand:import` once first." }, { status: 503 });

  if (body.kind === "font") {
    const name = path.basename(body.name ?? "").replace(/[^\w .-]/g, "");
    if (!/\.(ttf|otf)$/i.test(name)) return Response.json({ error: "Fonts must be .ttf or .otf." }, { status: 400 });
    await mkdir(path.join(BRAND_DIR, "fonts"), { recursive: true });
    // Saved under the font's own PostScript name (e.g. "Paralucent-Bold"), which is what the font roles look for.
    let postScript: string;
    try {
      const buf = await readFile(src);
      const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      postScript = (font.names.postScriptName?.en ?? path.parse(name).name).replace(/[^\w-]/g, "");
    } catch {
      await rm(src, { force: true });
      return Response.json({ error: "That font file could not be read." }, { status: 400 });
    }
    await rename(src, path.join(BRAND_DIR, "fonts", `${postScript}${path.extname(name).toLowerCase()}`));
    clearFontCache();
    return Response.json({ ok: true, font: postScript });
  }

  const hospital = HOSPITALS.find((h) => h.id === body.hospital);
  if (!hospital) return Response.json({ error: "Choose a hospital." }, { status: 400 });
  const info = await probe(src).catch(() => null);
  if (body.kind === "logo" && !info?.video) return Response.json({ error: "That is not an image." }, { status: 400 });
  if (body.kind !== "logo" && !(info?.video && info.duration > 0.5)) return Response.json({ error: "End screens must be videos." }, { status: 400 });
  const ext = path.extname(body.name ?? src).toLowerCase() || (body.kind === "logo" ? ".png" : ".mp4");
  const rel = body.kind === "logo" ? `logos/${hospital.id}${ext}` : `end-screens/${hospital.id}-${body.kind === "endShort" ? "short" : "long"}${ext}`;
  await mkdir(path.dirname(path.join(BRAND_DIR, rel)), { recursive: true });
  await rename(src, path.join(BRAND_DIR, rel));
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  manifest.hospitals[hospital.id] = { ...manifest.hospitals[hospital.id], [body.kind]: rel };
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2));
  if (body.kind === "logo") {
    for (const f of ["short", "long"]) await rm(path.join(BRAND_DIR, "cache", `logo-${hospital.id}-${f}.png`), { force: true });
  }
  return Response.json({ ok: true });
}
