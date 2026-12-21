// Myth vs Fact artwork: copies the template's pictures from fortis_assests/Myth facts into storage/brand/myth/
// and adds them to manifest.json. Run on its own (node scripts/import-myth.mjs) or from import-brand.mjs.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ff from "ffmpeg-static";

const DIR = "Myth facts/Myth facts";
const FILES = {
  // Plain teal background (crosses, dots, light lines): under the doctor's intro card and the question cards.
  background: "ChatGPT Image Jul 1, 2026, 02_46_28 PM.png",
  // The same background with the “Myth or Fact” title art on it.
  title: "ChatGPT Image Jul 1, 2026, 02_44_23 PM.png",
  // White 3D question marks glowing on grey: two clusters, cut out below.
  marks: "ChatGPT Image Jul 1, 2026, 12_33_42 PM.png",
};

const run = (args, opts) => execFileSync(ff, ["-v", "error", "-y", ...args], { maxBuffer: 1 << 28, ...opts });

/**
 * The question marks without their glow: pixels brighter than the glow (> 226 of 255) are the marks; holes inside a
 * mark (its shaded side) are filled; the edge is softened by one pixel. Returns the cluster cut to its own box.
 */
function cutMarks(src, box, out) {
  const W = 1024, H = 1536;
  const rgb = run(["-i", src, "-vf", `scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  const [x1, y1, x2, y2] = box;
  const w = x2 - x1, h = y2 - y1;
  const inside = new Uint8Array(w * h);
  const lum = (x, y) => {
    const i = ((y1 + y) * W + x1 + x) * 3;
    return 0.2126 * rgb[i] + 0.7152 * rgb[i + 1] + 0.0722 * rgb[i + 2];
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) inside[y * w + x] = lum(x, y) > 226 ? 1 : 0;
  // Fill holes: whatever the outside cannot reach without crossing a mark is part of a mark.
  const reached = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (reached[p] || inside[p]) continue;
    reached[p] = 1;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      // Softened edge: the share of the 3×3 neighbourhood that is mark.
      let n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const q = (y + dy) * w + x + dx;
          if (y + dy >= 0 && y + dy < h && x + dx >= 0 && x + dx < w && !reached[q]) n++;
        }
      const i = ((y1 + y) * W + x1 + x) * 3;
      rgba[p * 4] = rgb[i];
      rgba[p * 4 + 1] = rgb[i + 1];
      rgba[p * 4 + 2] = rgb[i + 2];
      rgba[p * 4 + 3] = Math.round((n / 9) * 255);
    }
  run(["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-i", "-", "-frames:v", "1", out], { input: rgba });
}

export async function importMyth(src, out) {
  const dest = path.join(out, "myth");
  await mkdir(dest, { recursive: true });
  const from = (k) => path.join(src, DIR, FILES[k]);
  run(["-i", from("background"), "-vf", "scale=1080:1920:flags=lanczos", path.join(dest, "background.png")]);
  // JPEG: the title is opaque and is drawn into every frame of its zoom; a JPEG decodes in half the time of the PNG.
  run(["-i", from("title"), "-vf", "scale=1080:1920:flags=lanczos", "-q:v", "2", path.join(dest, "title.jpg")]);
  // Cluster boxes in the 1024×1536 picture (found by brightness, with room for the soft edge).
  cutMarks(from("marks"), [630, 248, 990, 548], path.join(dest, "marks-top.png"));
  cutMarks(from("marks"), [64, 890, 378, 1160], path.join(dest, "marks-bottom.png"));
  return {
    background: "myth/background.png",
    title: "myth/title.jpg",
    marksTop: "myth/marks-top.png",
    marksBottom: "myth/marks-bottom.png",
  };
}

/**
 * Myth vs Fact's music: the track the sample's Premiere project plays ("Slam Dunk", FLYIN). Matched against the
 * sample's sound: one unbroken run from 10.142 s into the track.
 */
export async function importMythMusic(src, out) {
  const file = path.join(src, DIR, "01KJTNH27XSEQ1PZ11SD8ZHVGM.mp3");
  if (!existsSync(file)) return null;
  await mkdir(path.join(out, "music"), { recursive: true });
  await copyFile(file, path.join(out, "music", "myth_bgmusic.mp3"));
  return { file: "music/myth_bgmusic.mp3", name: "Myth vs Fact music", duration: 230.9, start: 10.142 };
}

// Run directly ("music" as the second argument: only the music): add the myth artwork to an existing manifest.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const SRC = path.resolve(process.argv[2] ?? "fortis_assests");
  const OUT = path.resolve(process.env.STORAGE_DIR ?? "storage", "brand");
  const file = path.join(OUT, "manifest.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  if (process.argv[3] !== "music") manifest.myth = await importMyth(SRC, OUT);
  manifest.mythMusic = await importMythMusic(SRC, OUT);
  await writeFile(file, JSON.stringify(manifest, null, 2));
  console.log(`Myth vs Fact ${process.argv[3] === "music" ? "music" : "artwork and music"} copied to ${OUT}.`);
}
