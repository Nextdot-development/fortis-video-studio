import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FFMPEG, ffmpeg } from "@/lib/media/ffmpeg";
import { cleanVoice, deepFilterAvailable, matchQuestions, measureKept, ridingGains, voiceLevel, voiceTone } from "@/lib/media/voice";
import { dir } from "@/lib/storage";

/** A "voice": a 220 Hz tone with syllable-like bursts, at `amp`, over faint noise; `clicks` adds sharp peaks. */
async function voice(name: string, amp: number, opts: { clicks?: boolean; noise?: number; seconds?: number } = {}) {
  const d = opts.seconds ?? 8;
  const file = path.join(await dir("tmp"), `${name}-${crypto.randomUUID()}.wav`);
  const click = opts.clicks ? "+0.9*between(mod(t,2),1,1.004)" : "";
  await ffmpeg([
    "-v", "error", "-f", "lavfi", "-i",
    `aevalsrc='${amp}*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*3*t))*gt(sin(2*PI*0.7*t),-0.3)${click}+${opts.noise ?? 0.0005}*(random(0)-0.5)':s=48000:d=${d}`,
    "-c:a", "pcm_s16le", file,
  ]);
  return file;
}

/** 50 ms levels in dB. */
function envelope(file: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const c = spawn(FFMPEG, ["-v", "error", "-i", file, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"]);
    const out: Buffer[] = [];
    c.stdout.on("data", (d: Buffer) => out.push(d));
    c.on("error", reject);
    c.on("close", () => {
      const b = Buffer.concat(out);
      const x = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
      const lv: number[] = [];
      for (let i = 0; i + 400 <= x.length; i += 400) {
        let s = 0;
        for (let j = i; j < i + 400; j++) s += x[j] * x[j];
        lv.push(10 * Math.log10(s / 400 + 1e-12));
      }
      resolve(lv);
    });
  });
}

describe("voice level", () => {
  it("raises a quiet voice to the house loudness", async () => {
    const file = await voice("quiet", 0.05);
    const v = await voiceLevel(file, [{ from: 0, to: 8 }], -14);
    expect(v.gain).toBeGreaterThan(10);
    expect(Math.abs(v.loudness - -14)).toBeLessThan(1);
    expect(v.capped).toBe(false);
  });

  it("brings a loud voice down instead of pushing it into the limiter", async () => {
    const quiet = await voiceLevel(await voice("q2", 0.05), [{ from: 0, to: 8 }], -14);
    const v = await voiceLevel(await voice("loud", 0.7), [{ from: 0, to: 8 }], -14);
    expect(v.gain).toBeLessThan(quiet.gain - 15);
    expect(Math.abs(v.loudness - -14)).toBeLessThan(1);
    expect(v.peak).toBeLessThanOrEqual(1.5 + 0.2);
  });

  it("stops short when raising it more would break up its loudest peaks", async () => {
    const v = await voiceLevel(await voice("peaky", 0.01, { clicks: true }), [{ from: 0, to: 8 }], -14);
    expect(v.capped).toBe(true);
    // At most 3 dB over the −1.5 dBFS limiter ceiling: the limiter barely touches it.
    expect(v.peak).toBeLessThanOrEqual(1.5 + 0.2);
    expect(v.loudness).toBeLessThan(-14);
  });

  it("measures only the kept parts of the recording", async () => {
    const file = await voice("parts", 0.05, { seconds: 8 });
    const all = await voiceLevel(file, [{ from: 0, to: 8 }], -14);
    const some = await voiceLevel(file, [{ from: 0, to: 3 }, { from: 5, to: 8 }], -14);
    expect(Math.abs(all.gain - some.gain)).toBeLessThan(3);
  });
});

describe.skipIf(!deepFilterAvailable())("background noise removal (DeepFilterNet)", () => {
  it("takes the noise out, keeps the voice in step, and is made once per recording", async () => {
    // Speech (tests/fixtures/speech.wav, Windows text to speech) over loud fan-like noise.
    const raw = path.join(await dir("tmp"), `noisy-${crypto.randomUUID()}.wav`);
    await ffmpeg([
      "-v", "error", "-i", path.join(process.cwd(), "tests", "fixtures", "speech.wav"),
      "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.03:r=48000:d=12",
      "-filter_complex", "[0:a]aresample=48000,adelay=1000,apad=whole_dur=12[s];[s][1:a]amix=inputs=2:normalize=0:duration=longest",
      "-c:a", "pcm_s16le", raw,
    ]);
    const t = Date.now();
    const clean = (await cleanVoice(raw))!;
    expect(clean).toBeTruthy();
    const before = await envelope(raw);
    const after = await envelope(clean);
    expect(Math.abs(after.length - before.length)).toBeLessThanOrEqual(2);
    const quiet = (lv: number[]) => [...lv].sort((a, b) => a - b)[Math.floor(lv.length * 0.1)];
    const loud = (lv: number[]) => [...lv].sort((a, b) => a - b)[Math.floor(lv.length * 0.9)];
    // Noise (the gaps) down by well over 10 dB, the voice by at most a few.
    expect(quiet(before) - quiet(after)).toBeGreaterThan(10);
    expect(loud(before) - loud(after)).toBeLessThan(4);
    // In step: the loud and quiet stretches line up to the 50 ms frame.
    let best = 0, bestScore = -Infinity;
    for (let d = -4; d <= 4; d++) {
      let s = 0;
      for (let i = 10; i < before.length - 10; i++) s += before[i] * (after[i + d] ?? 0);
      if (s > bestScore) [bestScore, best] = [s, d];
    }
    expect(best).toBe(0);
    // A second render uses the copy already made.
    const again = Date.now();
    expect(await cleanVoice(raw)).toBe(clean);
    expect(Date.now() - again).toBeLessThan(Math.max(200, (again - t) / 5));
  });
});

describe("voice enhance, softness and pitch", () => {
  it("adds nothing at the house settings", () => {
    expect(voiceTone({ enhance: 0, tone: 0, pitch: 0 })).toBe("");
    expect(voiceTone({})).toBe("");
  });

  it("builds the filters for each control, within their ranges", () => {
    const up = voiceTone({ enhance: 1, tone: 0, pitch: 12 });
    expect(up).toContain("rubberband=pitch=1.1892:formant=preserved"); // clamped to +3 semitones
    expect(up).toContain("equalizer=f=3200:t=q:w=1:g=3.50");
    expect(up).toContain("deesser");
    const soft = voiceTone({ tone: 1 });
    expect(soft).toContain("highshelf=f=4500:g=-6.00");
    expect(soft).not.toContain("deesser");
    expect(voiceTone({ tone: -1 })).toContain("highshelf=f=4500:g=4.00");
  });

  it("keeps the speech's length and timing when the pitch moves, and its level", async () => {
    const file = path.join(process.cwd(), "tests", "fixtures", "speech.wav");
    const seg = [{ from: 0, to: 11 }];
    const pre = voiceTone({ enhance: 1, tone: 0.5, pitch: 2 });
    // This recording's peaks hold it under -14 either way; the tone changes must not lower it, nor raise the peak.
    const [plain, toned] = await Promise.all([voiceLevel(file, seg, -14), voiceLevel(file, seg, -14, 0, pre)]);
    expect(Math.abs(toned.loudness - plain.loudness)).toBeLessThan(1);
    expect(toned.peak).toBeLessThanOrEqual(1.7);
    const out = path.join(await dir("tmp"), `pitch-${crypto.randomUUID()}.wav`);
    await ffmpeg(["-v", "error", "-i", file, "-af", `aresample=48000,${pre}anull`, out]);
    const [a, b] = await Promise.all([envelope(file), envelope(out)]);
    expect(Math.abs(a.length - b.length)).toBeLessThanOrEqual(1);
    // Best match between the two loudness curves at no shift (50 ms steps).
    const score = (lag: number) => a.reduce((s, v, i) => s + (b[i + lag] !== undefined ? -Math.abs(v - b[i + lag]) : -60), 0);
    expect([-2, -1, 1, 2].every((lag) => score(0) >= score(lag))).toBe(true);
  }, 60_000);
});

describe("evening out the doctor's level (Myth vs Fact)", () => {
  const speech = (n: number, l: number) => Array.from({ length: n }, (_, i) => (i % 25 < 20 ? l : -60));

  it("raises a quiet stretch and lowers a loud one towards the rest, within its limits, and leaves the pauses out of it", () => {
    const levels = [...speech(500, -24), ...speech(500, -30), ...speech(500, -18), ...speech(500, -45)];
    const g = ridingGains(levels, levels.map((_, i) => i < 1500));
    const at = (i: number) => levels[i] + g[i];
    expect(g[750]).toBeGreaterThan(3);
    expect(g[1250]).toBeLessThan(-1);
    expect(Math.abs(at(1250) - at(750))).toBeLessThan(Math.abs(levels[1250] - levels[750]) - 5);
    for (const v of g) expect(v).toBeLessThanOrEqual(6);
    for (const v of g) expect(v).toBeGreaterThanOrEqual(-4);
    // It glides: no step of more than 1 dB in 20 ms.
    for (let i = 1; i < g.length; i++) expect(Math.abs(g[i] - g[i - 1])).toBeLessThan(1);
  });

  it("does nothing to silence", () => {
    expect(ridingGains([-120, -120], [true, true])).toEqual([0, 0]);
  });
});

describe("the question voice beside the doctor's", () => {
  it("brings every question to the doctor's loudness, however it was recorded", { timeout: 60_000 }, async () => {
    const d = await dir("tmp");
    const make = async (name: string, graph: string) => {
      const f = path.join(d, name);
      await ffmpeg(["-f", "lavfi", "-i", graph, "-ar", "48000", "-ac", "1", f]);
      return f;
    };
    const voice = await make("q.wav", "aevalsrc='if(lt(t,3),0.02,0.2)*(sin(2*PI*300*t)+sin(2*PI*6000*t))':s=48000:d=6");
    const doctor = await make("d.wav", "aevalsrc='0.1*(sin(2*PI*300*t)+0.02*sin(2*PI*6000*t))':s=48000:d=6");
    const pieces = [{ from: 0, to: 2.9 }, { from: 3.1, to: 6 }];
    const chains = await matchQuestions(voice, pieces, { file: doctor, segments: [{ from: 0, to: 6 }] }, -17, 0.841);
    for (const [i, c] of chains.entries()) expect((await measureKept(voice, [pieces[i]], c)).loudness).toBeCloseTo(-17, 0);
    // Brighter than the doctor: softened.
    expect(chains[0]).toMatch(/highshelf=f=3500:g=-8/);
  });
});
