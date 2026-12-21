// Copies the brand files the renderer needs from fortis_assests/ into storage/brand/ and writes manifest.json.
// Usage: npm run brand:import [path-to-assets-folder]
import { copyFile, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import ffprobe from "ffprobe-static";

const SRC = path.resolve(process.argv[2] ?? "fortis_assests");
const OUT = path.resolve(process.env.STORAGE_DIR ?? "storage", "brand");
const DL = "drive-download-20261012T070657Z-1-001";

const HOSPITALS = {
  kalyan: { logo: `${DL}/Logos/FORTIS LOGO MULUND KALYAN.png`, short: `${DL}/Short End Screen/Kalyan.mp4`, long: `${DL}/Long End Screen/Fortis Hospital, Kalyan.mp4` },
  mulund: { logo: `${DL}/Logos/FORTIS LOGO MULUND KALYAN.png`, short: `${DL}/Short End Screen/Mulund 1.mp4`, long: `${DL}/Long End Screen/Fortis Hospital, Mulund.mp4` },
  vashi: { logo: "Hiranandani final logo.jpeg", short: `${DL}/Short End Screen/Hiranandani, Vashi.mp4`, long: `${DL}/Long End Screen/Fortis Hiranandani Hospital, Vashi_.mp4` },
  raheja: { logo: `${DL}/Logos/sl raheja logo.png`, short: `${DL}/Short End Screen/Raheja.mp4`, long: `${DL}/Long End Screen/S. L. Raheja Hospital- A Fortis Associate (2).mp4` },
};

const duration = (f) =>
  Number(execFileSync(ffprobe.path, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());

async function put(rel, dest) {
  const from = path.join(SRC, rel);
  await stat(from);
  await mkdir(path.dirname(path.join(OUT, dest)), { recursive: true });
  await copyFile(from, path.join(OUT, dest));
  return dest;
}

const manifest = { hospitals: {}, titleTemplate: null, plateHexagon: null, music: [], transitionSound: null };
for (const [id, h] of Object.entries(HOSPITALS)) {
  manifest.hospitals[id] = {
    logo: await put(h.logo, `logos/${id}${path.extname(h.logo).toLowerCase()}`),
    endShort: await put(h.short, `end-screens/${id}-short.mp4`),
    endLong: await put(h.long, `end-screens/${id}-long.mp4`),
  };
}
// The title template is uncompressed RGBA (1.7 GB) but opaque except a fixed image window. Keep it as
// H.264 plus a mask of that window; the slide image is placed under the template through the mask.
{
  const src = path.join(SRC, "Title screen - fortis long video.mov");
  await mkdir(path.join(OUT, "templates"), { recursive: true });
  const ff = (await import("ffmpeg-static")).default;
  const run = (args) => execFileSync(ff, ["-v", "error", "-y", ...args]);
  run(["-i", src, "-vf", "format=yuv420p", "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-an", path.join(OUT, "templates/title-long.mp4")]);
  run(["-ss", "2", "-i", src, "-frames:v", "1", "-vf", "alphaextract,negate", path.join(OUT, "templates/title-long-window.png")]);
  manifest.titleTemplate = { video: "templates/title-long.mp4", window: "templates/title-long-window.png", box: [1014, 176, 1794, 903] };
}

// Name plate: the hexagon with the Fortis hand, cut from the lower-third's hold frame (the rest is redrawn in code).
{
  const ff = (await import("ffmpeg-static")).default;
  await mkdir(path.join(OUT, "plate"), { recursive: true });
  execFileSync(ff, ["-v", "error", "-y", "-ss", "4", "-i", path.join(SRC, "lower third new", "Lower thrid 1.mov"),
    "-frames:v", "1", "-vf", "crop=296:263:489:409", "-pix_fmt", "rgba", path.join(OUT, "plate", "hexagon.png")]);
  manifest.plateHexagon = { file: "plate/hexagon.png", origin: [489, 409] };
}

const musicDir = path.join(SRC, "Fortis Background Music");
for (const name of (await readdir(musicDir)).sort()) {
  if (!/\.(mp3|wav|m4a|aac|mpeg)$/i.test(name)) continue;
  // The transition whoosh sits in the music folder but is a sound effect, not a track.
  if (/transition/i.test(name)) {
    const dest = await put(path.join("Fortis Background Music", name), `sfx/${name}`);
    manifest.transitionSound = { file: dest, duration: Math.round(duration(path.join(OUT, dest)) * 1000) / 1000, peak: await loudestMoment(path.join(OUT, dest)) };
    continue;
  }
  const dest = await put(path.join("Fortis Background Music", name), `music/${name.replace(/\.mpeg$/i, ".mp3")}`);
  manifest.music.push({ file: dest, name: name.replace(/\.[^.]+$/, ""), duration: Math.round(duration(path.join(OUT, dest)) * 10) / 10 });
}

// BG cut's own music (fortis_assests/bgcut_bgmusic.mpeg): kept apart from the track list, so only BG cut uses it.
const bgcutMusic = path.join(SRC, "bgcut_bgmusic.mpeg");
if (existsSync(bgcutMusic)) {
  const dest = await put("bgcut_bgmusic.mpeg", "music/bgcut_bgmusic.mp3");
  manifest.bgcutMusic = { file: dest, name: "BG cut music", duration: Math.round(duration(path.join(OUT, dest)) * 10) / 10 };
}

/** Second at which a short sound is loudest (20 ms steps), so its peak can be placed on the cut. */
async function loudestMoment(file) {
  const pcm = execFileSync((await import("ffmpeg-static")).default, ["-v", "error", "-i", file, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const s = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  let best = 0, at = 0;
  for (let i = 0; i + 160 <= s.length; i += 160) {
    let e = 0;
    for (let k = i; k < i + 160; k++) e += s[k] * s[k];
    if (e > best) [best, at] = [e, i / 8000];
  }
  return Math.round(at * 1000) / 1000;
}

// Testimonial told by the doctor: the "Stay tuned for Part 2" card's background (light grey glow, diagonal stripes), from
// its sample at 66.4 s, before the words come in. The corner logo the sample has is covered by ours in the film.
const storySample = path.resolve("public/brand/patient_testimonial_by_doctor.mp4");
if (existsSync(storySample)) {
  const ff = (await import("ffmpeg-static")).default;
  await mkdir(path.join(OUT, "doctor-story"), { recursive: true });
  execFileSync(ff, ["-v", "error", "-y", "-ss", "66.4", "-i", storySample, "-frames:v", "1", path.join(OUT, "doctor-story", "part-background.png")]);
}

// Myth vs Fact: background, title art, question marks and its music.
const myth = await import("./import-myth.mjs");
manifest.myth = await myth.importMyth(SRC, OUT);
manifest.mythMusic = await myth.importMythMusic(SRC, OUT);
// Guard of Honour: its music.
manifest.guardMusic = await (await import("./import-guard.mjs")).importGuardMusic(SRC, OUT);
// Patient testimonial end cards (#VoicesOfRecovery).
manifest.testimonialEnd = await (await import("./import-testimonial.mjs")).importTestimonial(SRC, OUT);

await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`Brand files copied to ${OUT}: ${Object.keys(manifest.hospitals).length} hospitals, ${manifest.music.length} music tracks${manifest.transitionSound ? ", transition sound" : ""}.`);
