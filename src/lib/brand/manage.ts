import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import opentype from "opentype.js";
import { db } from "@/lib/db";
import { ffmpegOutput } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { clearFontCache } from "@/lib/render/fonts";
import { STORAGE_DIR } from "@/lib/storage";
import { BRAND_DIR, type Manifest } from "./assets";
import { hospitalId, type Hospital } from "./hospitals";
import { refreshHospitals, saveHospitals } from "./hospitals-store";

/**
 * Everything the films are made from, changed on the Brand page: each hospital (and its logo, end screens and
 * testimonial end cards), music, the transition sound, fonts and the templates. A file can be added or replaced;
 * one a film can do without can be deleted. Required files can only be replaced, so a render never finds one missing.
 */

type Kind = "image" | "video" | "audio";

export type Slot = {
  id: string;
  label: string;
  kind: Kind;
  /** A film cannot be made without it: replace only. */
  required: boolean;
  /** Must keep the current file's size in pixels (artwork placed by measured coordinates). */
  sameSize?: boolean;
  /** Where it is now, inside the brand folder; null when there is none. */
  file: string | null;
  hint?: string;
};

const MANIFEST = () => path.join(BRAND_DIR, "manifest.json");
async function readManifest(): Promise<Manifest> {
  if (!existsSync(MANIFEST())) throw new Error("Brand files are missing. Run `npm run brand:import` once.");
  return JSON.parse(await readFile(MANIFEST(), "utf8"));
}
async function writeManifest(m: Manifest) {
  const tmp = `${MANIFEST()}.tmp`;
  await writeFile(tmp, JSON.stringify(m, null, 2));
  await rename(tmp, MANIFEST());
}

/** The single files (not music tracks or fonts), with where each sits in the manifest. */
function slotDefs(m: Manifest, hospitals: Hospital[]) {
  const defs: (Omit<Slot, "file"> & { get: (m: Manifest) => string | null | undefined; set: (m: Manifest, rel: string | null, extra?: Record<string, number>) => void; rel: (ext: string) => string; clears?: string[] })[] = [];
  for (const h of hospitals) {
    const hm = (mm: Manifest) => (mm.hospitals[h.id] ??= { logo: "", endShort: "", endLong: "" });
    defs.push(
      { id: `hospital:${h.id}:logo`, label: "Logo", kind: "image", required: true, get: (mm) => mm.hospitals[h.id]?.logo || null, set: (mm, r) => void (hm(mm).logo = r ?? ""), rel: (e) => `logos/${h.id}${e}`, clears: [`cache/logo-${h.id}-`], hint: "Any size: it is fitted into the white corner box." },
      { id: `hospital:${h.id}:endShort`, label: "Shorts end screen", kind: "video", required: true, get: (mm) => mm.hospitals[h.id]?.endShort || null, set: (mm, r) => void (hm(mm).endShort = r ?? ""), rel: (e) => `end-screens/${h.id}-short${e}`, hint: "A 1080 × 1920 video." },
      { id: `hospital:${h.id}:endLong`, label: "Long end screen", kind: "video", required: true, get: (mm) => mm.hospitals[h.id]?.endLong || null, set: (mm, r) => void (hm(mm).endLong = r ?? ""), rel: (e) => `end-screens/${h.id}-long${e}`, hint: "A 1920 × 1080 video." },
      { id: `hospital:${h.id}:testimonialShort`, label: "Testimonial end card (Shorts)", kind: "image", required: false, get: (mm) => mm.testimonialEnd?.[h.id]?.short ?? null, set: (mm, r) => setCard(mm, h.id, "short", r), rel: (e) => `end-screens/${h.id}-testimonial-short${e}`, hint: "A 1080 × 1920 picture. Without one, the Shorts end screen is used." },
      { id: `hospital:${h.id}:testimonialLong`, label: "Testimonial end card (long)", kind: "image", required: false, get: (mm) => mm.testimonialEnd?.[h.id]?.long ?? null, set: (mm, r) => setCard(mm, h.id, "long", r), rel: (e) => `end-screens/${h.id}-testimonial-long${e}`, hint: "A 1920 × 1080 picture. Without one, the long end screen is used." },
    );
  }
  defs.push(
    { id: "backgroundMusic", label: "Background music", kind: "audio", required: true, get: (mm) => mm.backgroundMusic?.file, set: (mm, r, x) => void (mm.backgroundMusic = r ? { file: r, name: "Background music", duration: x?.duration ?? 0 } : null), rel: (e) => `music/Backgroundmusic${e}`, hint: "Plays under every film except the types with their own (loops if the film is longer)." },
    { id: "bgcutMusic", label: "BG cut background music", kind: "audio", required: false, get: (mm) => mm.bgcutMusic?.file, set: (mm, r, x) => void (mm.bgcutMusic = r ? { file: r, name: "BG cut music", duration: x?.duration ?? 0 } : null), rel: (e) => `music/bgcut_bgmusic${e}`, hint: "Plays under every BG cut film unless a track is chosen in its Sound tab." },
    { id: "mythMusic", label: "Myth vs Fact background music", kind: "audio", required: false, get: (mm) => mm.mythMusic?.file, set: (mm, r, x) => void (mm.mythMusic = r ? { file: r, name: "Myth vs Fact music", duration: x?.duration ?? 0 } : null), rel: (e) => `music/myth_bgmusic${e}`, hint: "Full on the opening, low under the doctor, up again on the end screen. Without one, the background music is used." },
    { id: "guardMusic", label: "Guard of Honour music", kind: "audio", required: false, get: (mm) => mm.guardMusic?.file, set: (mm, r, x) => void (mm.guardMusic = r ? { file: r, name: "Guard of Honour music", duration: x?.duration ?? 0 } : null), rel: (e) => `music/guard_bgmusic${e}`, hint: "The only sound of a Guard of Honour film. Without one, it is silent." },
    { id: "transitionSound", label: "Transition whoosh", kind: "audio", required: false, get: (mm) => mm.transitionSound?.file, set: (mm, r, x) => void (mm.transitionSound = r ? { file: r, duration: x?.duration ?? 0, peak: x?.peak ?? 0 } : null), rel: (e) => `sfx/transition${e}`, hint: "Played at each cut to and from b-roll, its loudest moment on the cut. Without one, cuts are silent." },
    { id: "titleVideo", label: "Title card background (long videos)", kind: "video", required: true, sameSize: true, get: (mm) => mm.titleTemplate?.video, set: (mm, r) => void (mm.titleTemplate = { ...mm.titleTemplate!, video: r! }), rel: (e) => `templates/title-long${e}` },
    { id: "titleWindow", label: "Title card window mask", kind: "image", required: true, sameSize: true, get: (mm) => mm.titleTemplate?.window, set: (mm, r) => void (mm.titleTemplate = { ...mm.titleTemplate!, window: r! }), rel: (e) => `templates/title-long-window${e}` },
    { id: "plateHexagon", label: "Name plate hexagon", kind: "image", required: true, sameSize: true, get: (mm) => mm.plateHexagon?.file, set: (mm, r) => void (mm.plateHexagon = { ...mm.plateHexagon!, file: r! }), rel: (e) => `plate/hexagon${e}` },
    { id: "mythBackground", label: "Myth vs Fact background", kind: "image", required: true, sameSize: true, get: (mm) => mm.myth?.background, set: (mm, r) => void (mm.myth = { ...mm.myth!, background: r! }), rel: (e) => `myth/background${e}`, clears: ["tmp:myth-cards"] },
    { id: "mythTitle", label: "Myth vs Fact title", kind: "image", required: true, sameSize: true, get: (mm) => mm.myth?.title, set: (mm, r) => void (mm.myth = { ...mm.myth!, title: r! }), rel: (e) => `myth/title${e}`, clears: ["tmp:myth-cards"] },
    { id: "mythMarksTop", label: "Myth vs Fact question marks (top)", kind: "image", required: true, sameSize: true, get: (mm) => mm.myth?.marksTop, set: (mm, r) => void (mm.myth = { ...mm.myth!, marksTop: r! }), rel: (e) => `myth/marks-top${e}`, clears: ["tmp:myth-cards"] },
    { id: "mythMarksBottom", label: "Myth vs Fact question marks (bottom)", kind: "image", required: true, sameSize: true, get: (mm) => mm.myth?.marksBottom, set: (mm, r) => void (mm.myth = { ...mm.myth!, marksBottom: r! }), rel: (e) => `myth/marks-bottom${e}`, clears: ["tmp:myth-cards"] },
    {
      id: "partBackground", label: "“Stay tuned for Part 2” background", kind: "image", required: true, sameSize: true,
      get: () => (existsSync(path.join(BRAND_DIR, "doctor-story", "part-background.png")) ? "doctor-story/part-background.png" : null),
      set: () => {}, rel: () => "doctor-story/part-background.png", clears: ["tmp:part-cards"],
    },
  );
  void m;
  return defs;
}

function setCard(m: Manifest, id: string, format: "short" | "long", rel: string | null) {
  const all = (m.testimonialEnd ??= {});
  const own = { ...(all[id] ?? {}) };
  if (rel) own[format] = rel;
  else delete own[format];
  if (Object.keys(own).length) all[id] = own;
  else delete all[id];
}

/** Every single brand file, for the Brand page. */
export async function brandSlots(): Promise<Slot[]> {
  const m = await readManifest();
  return slotDefs(m, refreshHospitals()).map((d) => ({ id: d.id, label: d.label, kind: d.kind, required: d.required, sameSize: d.sameSize, hint: d.hint, file: d.get(m) ?? null }));
}

/** What a file is, checked against what the slot needs. */
async function check(file: string, kind: Kind) {
  const info = await probe(file).catch(() => null);
  const still = !!info?.video && (info.duration <= 0.5 || /^(png|mjpeg|bmp|webp|gif|tiff)$/.test(info.video.codec));
  if (kind === "image" && !still) throw new Error("That is not a picture (PNG, JPG or WebP).");
  if (kind === "video" && !(info?.video && !still && info.duration > 0.5)) throw new Error("That is not a video.");
  if (kind === "audio" && !(info?.audio && info.duration > 0.2)) throw new Error("That is not a sound file (MP3, WAV or M4A).");
  return info!;
}

/** Second at which a short sound is loudest (20 ms steps), so its peak can be placed on the cut. */
async function loudestMoment(file: string): Promise<number> {
  const pcm = await ffmpegOutput(["-i", file, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"]);
  const s = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 4));
  let best = 0, at = 0;
  for (let i = 0; i + 160 <= s.length; i += 160) {
    let e = 0;
    for (let k = i; k < i + 160; k++) e += s[k] * s[k];
    if (e > best) [best, at] = [e, i / 8000];
  }
  return Math.round(at * 1000) / 1000;
}

const extOf = (name: string, fallback: string) => {
  const e = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "");
  return e.length > 1 && e.length <= 6 ? e : fallback;
};

async function clear(prefixes: string[] = []) {
  for (const c of prefixes) {
    if (c.startsWith("tmp:")) {
      await rm(path.join(STORAGE_DIR, "tmp", c.slice(4)), { recursive: true, force: true });
      continue;
    }
    const dir = path.join(BRAND_DIR, path.dirname(c));
    const start = path.basename(c);
    for (const n of await readdir(dir).catch(() => [] as string[])) if (n.startsWith(start)) await rm(path.join(dir, n), { force: true });
  }
}

/** Puts an uploaded file in a slot (moving it into the brand folder), replacing what was there. */
export async function replaceSlot(id: string, src: string, originalName: string): Promise<void> {
  const m = await readManifest();
  const def = slotDefs(m, refreshHospitals()).find((d) => d.id === id);
  if (!def) throw new Error("That brand file is not known.");
  try {
    const info = await check(src, def.kind);
    const before = def.get(m) ?? null;
    if (def.sameSize && before && existsSync(path.join(BRAND_DIR, before))) {
      const was = await probe(path.join(BRAND_DIR, before));
      if (was.width !== info.width || was.height !== info.height) throw new Error(`It must be ${was.width} × ${was.height} pixels, like the one it replaces (this is ${info.width} × ${info.height}).`);
    }
    const fallback = def.kind === "image" ? ".png" : def.kind === "video" ? ".mp4" : ".mp3";
    const rel = def.id === "partBackground" ? def.rel("") : def.rel(extOf(originalName, fallback));
    if (def.id === "partBackground" && extOf(originalName, ".png") !== ".png") throw new Error("It must be a PNG picture.");
    const dest = path.join(BRAND_DIR, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await rename(src, dest);
    const extra = def.kind === "audio" ? { duration: Math.round(info.duration * 1000) / 1000, peak: def.id === "transitionSound" ? await loudestMoment(dest) : 0 } : undefined;
    def.set(m, rel, extra);
    await writeManifest(m);
    if (before && before !== rel) await rm(path.join(BRAND_DIR, before), { force: true });
    await clear(def.clears);
  } finally {
    await rm(src, { force: true });
  }
}

/** Takes a file out of a slot a film can do without (and deletes it). */
export async function deleteSlot(id: string): Promise<void> {
  const m = await readManifest();
  const def = slotDefs(m, refreshHospitals()).find((d) => d.id === id);
  if (!def) throw new Error("That brand file is not known.");
  if (def.required) throw new Error(`Films cannot be made without the ${def.label.toLowerCase()}: replace it instead.`);
  const before = def.get(m) ?? null;
  def.set(m, null);
  await writeManifest(m);
  if (before) await rm(path.join(BRAND_DIR, before), { force: true });
}

// Music tracks.

/** Adds a track to the music films can use. */
export async function addMusic(src: string, originalName: string): Promise<string> {
  try {
    const info = await check(src, "audio");
    const m = await readManifest();
    const base = path.basename(originalName, path.extname(originalName)).replace(/[^\w .()&,-]/g, "").trim().slice(0, 80) || "Track";
    let name = base;
    for (let i = 2; m.music.some((t) => t.name === name); i++) name = `${base} (${i})`;
    const rel = `music/${name}${extOf(originalName, ".mp3")}`;
    await mkdir(path.join(BRAND_DIR, "music"), { recursive: true });
    await rename(src, path.join(BRAND_DIR, rel));
    m.music.push({ file: rel, name, duration: Math.round(info.duration * 10) / 10 });
    await writeManifest(m);
    return name;
  } finally {
    await rm(src, { force: true });
  }
}

/** Takes a track out (films that chose it get the default track). */
export async function deleteMusic(file: string): Promise<void> {
  const m = await readManifest();
  const t = m.music.find((x) => x.file === file);
  if (!t) throw new Error("That track is no longer there.");
  m.music = m.music.filter((x) => x.file !== file);
  await writeManifest(m);
  if (m.bgcutMusic?.file !== file) await rm(path.join(BRAND_DIR, file), { force: true });
}

// Fonts.

const FONT_DIR = () => path.join(BRAND_DIR, "fonts");

/** The fonts added on the Brand page (storage/brand/fonts); the fonts the studio comes with are not listed. */
export async function brandFonts(): Promise<{ file: string; name: string }[]> {
  const names = await readdir(FONT_DIR()).catch(() => [] as string[]);
  return names.filter((n) => /\.(ttf|otf)$/i.test(n)).sort().map((n) => ({ file: n, name: path.basename(n, path.extname(n)) }));
}

/** Adds a font, saved under its own PostScript name (what the font roles look for); a font of that name is replaced. */
export async function addFont(src: string, originalName: string): Promise<string> {
  try {
    const name = path.basename(originalName).replace(/[^\w .-]/g, "");
    if (!/\.(ttf|otf)$/i.test(name)) throw new Error("Fonts must be .ttf or .otf.");
    let postScript: string;
    try {
      const buf = await readFile(src);
      const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      // Newer opentype.js keeps names per platform (windows, macintosh); older ones at the top.
      const names = font.names as unknown as Record<string, { postScriptName?: { en?: string } } | { en?: string } | undefined>;
      const ps = (names.windows as { postScriptName?: { en?: string } } | undefined)?.postScriptName?.en ?? (names.macintosh as { postScriptName?: { en?: string } } | undefined)?.postScriptName?.en ?? (names.postScriptName as { en?: string } | undefined)?.en;
      postScript = (ps ?? path.parse(name).name).replace(/[^\w-]/g, "");
    } catch {
      throw new Error("That font file could not be read.");
    }
    await mkdir(FONT_DIR(), { recursive: true });
    await rename(src, path.join(FONT_DIR(), `${postScript}${path.extname(name).toLowerCase()}`));
    clearFontCache();
    return postScript;
  } finally {
    await rm(src, { force: true });
  }
}

export async function deleteFont(file: string): Promise<void> {
  if (!(await brandFonts()).some((f) => f.file === file)) throw new Error("That font is no longer there.");
  await rm(path.join(FONT_DIR(), file), { force: true });
  clearFontCache();
}

// Hospitals.

type HospitalInput = { name?: unknown; short?: unknown; aliases?: unknown; logoOnEndScreen?: unknown };

function readInput(x: HospitalInput, current?: Hospital): Omit<Hospital, "id"> {
  const name = typeof x.name === "string" ? x.name.trim().slice(0, 120) : current?.name ?? "";
  if (!name) throw new Error("Give the hospital's full name, as it should appear.");
  const short = typeof x.short === "string" && x.short.trim() ? x.short.trim().slice(0, 40) : current?.short ?? name;
  const aliases = Array.isArray(x.aliases)
    ? x.aliases.filter((a): a is string => typeof a === "string" && !!a.trim()).map((a) => a.trim().toLowerCase().slice(0, 40))
    : typeof x.aliases === "string"
      ? x.aliases.split(",").map((a) => a.trim().toLowerCase()).filter(Boolean)
      : current?.aliases ?? [];
  return { name, short, aliases: aliases.length ? aliases : [short.toLowerCase()], logoOnEndScreen: typeof x.logoOnEndScreen === "boolean" ? x.logoOnEndScreen : current?.logoOnEndScreen ?? false };
}

/** Edits that use each hospital. */
export async function hospitalUse(): Promise<Record<string, number>> {
  const rows = await (await db()).query<{ hospital: string; n: number }>("select hospital, count(*)::int as n from edits where hospital is not null group by hospital");
  return Object.fromEntries(rows.map((r) => [r.hospital, r.n]));
}

export async function addHospital(x: HospitalInput): Promise<Hospital> {
  const list = refreshHospitals();
  const h = readInput(x);
  if (list.some((o) => o.name.toLowerCase() === h.name.toLowerCase())) throw new Error("There is already a hospital of that name.");
  const made = { id: hospitalId(h.short, list.map((o) => o.id)), ...h };
  await saveHospitals([...list, made]);
  return made;
}

export async function updateHospital(id: string, x: HospitalInput): Promise<void> {
  const list = refreshHospitals();
  const current = list.find((h) => h.id === id);
  if (!current) throw new Error("That hospital is no longer in the list.");
  const h = readInput(x, current);
  await saveHospitals(list.map((o) => (o.id === id ? { id, ...h } : o)));
}

/** Removes a hospital and its files. Not while an edit uses it: those edits would have no logo or end screen. */
export async function deleteHospital(id: string): Promise<void> {
  const list = refreshHospitals();
  if (!list.some((h) => h.id === id)) throw new Error("That hospital is no longer in the list.");
  if (list.length === 1) throw new Error("The studio needs at least one hospital.");
  const used = (await hospitalUse())[id] ?? 0;
  if (used) throw new Error(`${used} ${used === 1 ? "edit uses" : "edits use"} this hospital. Choose another hospital for ${used === 1 ? "it" : "them"} (or delete ${used === 1 ? "it" : "them"}) first.`);
  const m = await readManifest();
  const own = m.hospitals[id];
  const files = [own?.logo, own?.endShort, own?.endLong, m.testimonialEnd?.[id]?.short, m.testimonialEnd?.[id]?.long].filter((f): f is string => !!f);
  delete m.hospitals[id];
  if (m.testimonialEnd) delete m.testimonialEnd[id];
  await writeManifest(m);
  await saveHospitals(list.filter((h) => h.id !== id));
  for (const f of files) await rm(path.join(BRAND_DIR, f), { force: true });
  await clear([`cache/logo-${id}-`]);
}
