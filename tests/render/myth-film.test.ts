import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { endScreen } from "@/lib/brand/assets";
import { silences } from "@/lib/media/audio";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { probe } from "@/lib/media/probe";
import { fpsOf, renderFilm } from "@/lib/render/film";
import { cardTimes, OPENING_LENGTH, QUESTION_CARD, questionCardLength, splitVoice, type MythCard } from "@/lib/render/myth";
import { MYTH, mythCardClips } from "@/lib/render/myth-cards";
import { withDefaults } from "@/lib/render/settings";
import type { Timeline } from "@/lib/render/timeline";
import { dir } from "@/lib/storage";
import { makeClip } from "../helpers/clips";

const tmp = async (name: string) => path.join(await dir("tmp"), `${crypto.randomUUID()}-${name}`);

/** RGB of one pixel of the frame at `t` seconds. */
function pixel(file: string, t: number, x: number, y: number): number[] {
  const out = execFileSync(FFMPEG, ["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  return [...out.subarray(0, 3)];
}

describe.skipIf(!existsSync("storage/brand/manifest.json"))("Myth vs Fact film", () => {
  it("puts the intro, title and a card before each answer, with each card's piece of the question voice", { timeout: 300_000 }, async () => {
    // The doctor: 8 s of colour bars with a 440 Hz tone. The question voice: two "questions" at 600 Hz with a pause.
    const raw = await makeClip(await tmp("raw.mp4"), { width: 540, height: 960, seconds: 8, fps: 30 });
    const voice = await tmp("voice.wav");
    await ffmpeg(["-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t,2.5),1.5),0.3*sin(2*PI*600*t),0)':s=48000:d=5", voice]);
    const pieces = splitVoice(await silences(voice), 5, 2)!;
    expect(pieces).toHaveLength(2);
    const photo = await tmp("photo.jpg");
    await ffmpeg(["-f", "lavfi", "-i", "color=c=0xC08060:s=600x600", "-frames:v", "1", photo]);

    const cards: MythCard[] = [
      { kind: "opening", at: 0, length: OPENING_LENGTH },
      { kind: "question", index: 0, text: "Is infertility caused only by hormonal imbalances?", at: 0, length: questionCardLength("x", pieces[0].to - pieces[0].from), voice: pieces[0] },
      { kind: "question", index: 1, text: "Painful periods normal after the age of 30?", at: 3, length: questionCardLength("x", null), voice: null },
    ];
    const timeline: Timeline = {
      format: "short", duration: 7, segments: [{ from: 0, to: 3 }, { from: 4, to: 8 }],
      panels: [], brolls: [], titleCards: [], plate: null, warnings: [],
      captions: [{ start: 0.2, end: 1.5, text: "Absolutely not," }, { start: 3.2, end: 4.5, text: "Painful period" }],
      myth: { cards },
    };
    const info = await probe(raw);
    const fps = fpsOf(info);
    const clips = await mythCardClips({ cards, speaker: { name: "Dr Test Doctor", designation: "Consultant", regNo: "1234", organisation: "Fortis Hiranandani Hospital, Vashi" }, photo, fps });
    const out = await tmp("film.mp4");
    const { duration } = await renderFilm({
      raw, probe: info, analysis: { floor: -60, loudness: -20 }, timeline, hospital: "vashi", brolls: [],
      settings: withDefaults({ sound: { music: "none", transitionSound: false, denoise: false } } as never),
      workDir: await tmp("work"), out, myth: { clips, voice },
    });

    const [opening, q0, q1] = cardTimes(cards);
    const end = (await probe(await endScreen("vashi", "short"))).duration;
    expect(duration).toBeCloseTo(7 + opening.end - opening.start + (q0.end - q0.start) + (q1.end - q1.start) + end, 1);

    // The title is up at 5 s; the first card's text and the background around it during its hold.
    const card = pixel(out, q0.start + 2, MYTH.card.x + 40, MYTH.card.y + 40);
    expect(card[1]).toBeGreaterThan(card[0] + 40); // teal, not the test pattern
    // The doctor (test pattern) comes back right after each card: not the teal background.
    const doctor = pixel(out, q0.end + 0.6, 60, 1700);
    const teal = pixel(out, q1.start + 1.5, 60, 1700);
    expect(Math.abs(doctor[0] - teal[0]) + Math.abs(doctor[1] - teal[1]) + Math.abs(doctor[2] - teal[2])).toBeGreaterThan(60);

    // The first card plays its piece of the voice; the second has none and is silent; the doctor's own sound stays.
    expect(peakDb(out, q0.start + QUESTION_CARD.voiceAt + 0.2, q0.start + QUESTION_CARD.voiceAt + 1.2)).toBeGreaterThan(-30);
    expect(peakDb(out, q1.start + 0.4, q1.end - 0.3)).toBeLessThan(-60);
    expect(peakDb(out, q0.end + 0.5, q0.end + 2)).toBeGreaterThan(-30);
  });
});

/** Loudest sample (dBFS) between two times of a file's sound (astats reports on stderr). */
function peakDb(file: string, from: number, to: number): number {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-nostats", "-ss", from.toFixed(3), "-t", (to - from).toFixed(3), "-i", file, "-map", "0:a:0", "-af", "astats=measure_perchannel=none", "-f", "null", "-"], {
    encoding: "utf8",
  });
  const m = /Peak level dB: (-?[\d.]+|-inf)/.exec(r.stderr);
  return !m || m[1] === "-inf" ? -Infinity : Number(m[1]);
}
