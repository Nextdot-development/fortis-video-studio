"use client";

import { useEffect, useState } from "react";
import { AutosaveBar } from "@/components/autosave-bar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { FullEdit } from "@/hooks/use-edit";
import { useAutosave } from "@/hooks/use-autosave";
import { isGuard } from "@/lib/edit-kinds";
import type { Edit } from "@/lib/edits";
import { DEFAULT_SOUND, withDefaults, type Sound } from "@/lib/render/settings";

type Track = { file: string; name: string; duration: number };
type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string> };

const AUTO = "__auto__";
const NONE = "none";
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)} dB`;
const semis = (n: number) => (n === 0 ? "As recorded" : `${n > 0 ? "+" : ""}${n} semitone${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "higher" : "lower"}`);
const toneLabel = (n: number) => (n === 0 ? "As recorded" : `${Math.round(Math.abs(n) * 100)} % ${n > 0 ? "softer" : "brighter"}`);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function SoundTab({ edit, save }: Props) {
  const saved = withDefaults(edit.settings as never).sound;
  const [sound, setSound] = useState<Sound>(saved);
  const [tracks, setTracks] = useState<Track[]>([]);
  const auto = useAutosave({ value: sound, saved, save: (s) => save({ settings: { sound: s } }) });
  const analysis = edit.recording?.analysis;

  useEffect(() => {
    fetch("/api/brand")
      .then((r) => r.json())
      .then((b) => setTracks(b.musicChoices ?? []))
      .catch(() => {});
  }, []);

  const set = (p: Partial<Sound>) => setSound((s) => ({ ...s, ...p }));
  // The voice preview: about 15 s with the sliders as they are now (or the recording as it is).
  const [listen, setListen] = useState<{ src: string; loading: boolean } | null>(null);
  const play = (original: boolean) => {
    const q = new URLSearchParams(
      original
        ? { original: "1" }
        : { level: String(sound.level), denoise: sound.denoise ? "1" : "0", enhance: String(sound.enhance), tone: String(sound.tone), pitch: String(sound.pitch) },
    );
    q.set("n", String(Date.now()));
    setListen({ src: `/api/edits/${edit.id}/voice?${q}`, loading: true });
  };
  const playQuestion = () => setListen({ src: `/api/edits/${edit.id}/voice?question=1&questionPitch=${sound.questionPitch}&n=${Date.now()}`, loading: true });
  // Myth vs Fact: both voices measured, and the question voice set to the doctor's pitch.
  const myth = edit.kind === "myth-fact";
  const hasQuestionVoice = !!(edit.settings as { myth?: { voice?: string | null } }).myth?.voice;
  const [pitches, setPitches] = useState<{ doctor: number; question: number; match: number; reached: boolean } | { error: string } | "busy" | null>(null);
  const matchPitch = async () => {
    setPitches("busy");
    const r = await fetch(`/api/edits/${edit.id}/pitch`, { cache: "no-store" }).catch(() => null);
    const body = r ? await r.json().catch(() => null) : null;
    if (!r?.ok || !body) return setPitches({ error: body?.error ?? "The voices could not be measured." });
    setPitches(body);
    set({ questionPitch: body.match });
  };
  const musicValue = sound.music === null ? AUTO : sound.music;
  const track = tracks.find((t) => t.file === sound.music);
  // The house track: BG cut and Myth vs Fact have their own, the background music is for everything else.
  const guard = isGuard(edit.kind);
  const own = edit.kind === "bg-cut" ? "BG cut music" : edit.kind === "myth-fact" ? "Myth vs Fact music" : guard ? "Guard of Honour music" : null;
  const houseLabel = own && tracks.some((t) => t.name === own) ? `${own} (house)` : "Background music (house)";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sound</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex max-w-2xl flex-col gap-6">
          {guard && <p className="text-13 text-muted-foreground">Music is the only sound of this film: the clips are silent.</p>}
          {!guard && (<>
          <div>
            <div className="mb-2 flex justify-between">
              <Label>Voice level</Label>
              <span className="text-13 text-muted-foreground tabular-nums">{sound.level === 0 ? "Automatic" : `Automatic ${signed(sound.level)}`}</span>
            </div>
            <Slider aria-label="Voice level" min={-6} max={6} step={0.5} value={[sound.level]} onValueChange={([v]) => set({ level: v })} />
          </div>
          {analysis && (
            <p className="rounded-sm bg-muted px-3.5 py-3 text-13 text-muted-foreground tabular-nums">
              Recording: {analysis.pauses.length} pauses · room noise {Math.round(analysis.floor)} dB · speech {Math.round(analysis.speech)} dB · loudness{" "}
              {analysis.loudness.toFixed(1)} LUFS.
            </p>
          )}
          <div className="flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
            <div>
              <Label htmlFor="denoise">Remove background noise</Label>
              <p className="text-13 text-muted-foreground">{edit.kind === "myth-fact" ? "Cleans the gaps between words (fans, AC, traffic, hum). The doctor's words are never lowered." : "Takes out background noise (fans, AC, traffic, hum) and keeps the voice natural."}</p>
            </div>
            <Switch id="denoise" checked={sound.denoise} onCheckedChange={(v) => set({ denoise: v })} />
          </div>
          <div>
            <div className="mb-2 flex justify-between">
              <Label>Enhance voice</Label>
              <span className="text-13 text-muted-foreground tabular-nums">{sound.enhance === 0 ? "Off" : `${Math.round(sound.enhance * 100)} %`}</span>
            </div>
            <Slider aria-label="Enhance voice" min={0} max={1} step={0.05} value={[sound.enhance]} onValueChange={([v]) => set({ enhance: v })} />
            <p className="mt-1.5 text-13 text-muted-foreground">Clearer speech: less boxy room sound, more presence, with sharp “s” sounds kept down.</p>
          </div>
          <div>
            <div className="mb-2 flex justify-between">
              <Label>Softness</Label>
              <span className="text-13 text-muted-foreground tabular-nums">{toneLabel(sound.tone)}</span>
            </div>
            <Slider aria-label="Softness" min={-1} max={1} step={0.05} value={[sound.tone]} onValueChange={([v]) => set({ tone: v })} />
            <div className="mt-1 flex justify-between text-13 text-muted-foreground">
              <span>Brighter</span>
              <span>Softer, warmer</span>
            </div>
          </div>
          <div>
            <div className="mb-2 flex justify-between">
              <Label>Pitch</Label>
              <span className="text-13 text-muted-foreground tabular-nums">{semis(sound.pitch)}</span>
            </div>
            <Slider aria-label="Pitch" min={-3} max={3} step={0.5} value={[sound.pitch]} onValueChange={([v]) => set({ pitch: v })} />
            <p className="mt-1.5 text-13 text-muted-foreground">
              {myth ? "The doctor's voice. " : ""}Moves the voice up or down while keeping it natural and in step with the lips. Small changes sound best.
            </p>
          </div>
          {myth && (
            <div>
              <div className="mb-2 flex justify-between">
                <Label>Question voice pitch</Label>
                <span className="text-13 text-muted-foreground tabular-nums">{semis(sound.questionPitch)}</span>
              </div>
              <Slider aria-label="Question voice pitch" min={-6} max={6} step={0.5} value={[sound.questionPitch]} onValueChange={([v]) => set({ questionPitch: v })} disabled={!hasQuestionVoice} />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={matchPitch} disabled={!hasQuestionVoice || pitches === "busy"}>
                  {pitches === "busy" ? "Measuring both voices…" : "Match the doctor's pitch"}
                </Button>
                <Button size="sm" variant="outline" onClick={playQuestion} disabled={!hasQuestionVoice}>
                  Listen to the questions
                </Button>
              </div>
              <p className="mt-1.5 text-13 text-muted-foreground">
                {!hasQuestionVoice
                  ? "Add the question voice in the Questions tab first."
                  : pitches && pitches !== "busy" && "doctor" in pitches
                    ? `Doctor about ${pitches.doctor} Hz, question voice about ${pitches.question} Hz: set to ${semis(pitches.match).toLowerCase()}${pitches.reached ? "." : ", as far as it goes while still sounding natural."}`
                    : pitches && pitches !== "busy" && "error" in pitches
                      ? pitches.error
                      : "The AI voice reading the questions. Match sets it to the doctor's pitch (including the doctor's own change above); fine-tune by ear."}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-2 rounded-sm border px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => play(false)}>Listen with these settings</Button>
              <Button size="sm" variant="outline" onClick={() => play(true)}>Listen to the original</Button>
              {listen?.loading && <span className="text-13 text-muted-foreground">Preparing… (the first time, cleaning the voice takes a while)</span>}
            </div>
            {listen && (
              <audio
                key={listen.src}
                controls
                autoPlay
                src={listen.src}
                onCanPlay={() => setListen((l) => l && { ...l, loading: false })}
                onError={() => setListen((l) => l && { ...l, loading: false })}
                className="w-full"
              />
            )}
            <p className="text-13 text-muted-foreground">The first 15 seconds of the film&apos;s voice, without music.</p>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-sm border px-3.5 py-3">
            <div>
              <Label htmlFor="transition-sound">Transition sound</Label>
              <p className="text-13 text-muted-foreground">{edit.kind === "myth-fact" ? "A short whoosh as the title and each question card come in, never over the doctor." : "A short whoosh with the light flash wherever the film cuts between the doctor and b-roll."}</p>
            </div>
            <Switch id="transition-sound" checked={sound.transitionSound} onCheckedChange={(v) => set({ transitionSound: v })} />
          </div>
          </>)}
          <Field label="Background music" htmlFor="music">
            <Select value={musicValue} onValueChange={(v) => set({ music: v === AUTO ? null : v })}>
              <SelectTrigger id="music">
                <SelectValue>{musicValue === AUTO ? houseLabel : musicValue === NONE ? "No music" : (track?.name ?? houseLabel)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>{houseLabel}</SelectItem>
                <SelectItem value={NONE}>No music</SelectItem>
                {tracks.map((t) => (
                  <SelectItem key={t.file} value={t.file}>
                    {t.name} · {mmss(t.duration)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {track && <audio controls src={`/api/brand/file?path=${encodeURIComponent(track.file)}`} className="w-full" />}
          {sound.music !== NONE && (
            <div>
              <div className="mb-2 flex justify-between">
                <Label>Music level</Label>
                <span className="text-13 text-muted-foreground tabular-nums">{signed(sound.musicLevel)}</span>
              </div>
              <Slider aria-label="Music level" min={-12} max={6} step={0.5} value={[sound.musicLevel]} onValueChange={([v]) => set({ musicLevel: v })} />
              <p className="mt-1.5 text-13 text-muted-foreground">
                {guard
                  ? "0 dB is as loud as the sample."
                  : edit.kind === "myth-fact"
                  ? "0 dB is the sample's mix: full on the opening, 20 dB under the voice, up again on the end screen."
                  : `0 dB is the house mix: 9 dB under the voice${edit.format === "short" ? ", rising on the end screen" : ""}.`}
              </p>
            </div>
          )}
        </div>
        <AutosaveBar state={auto} rendered={edit.status === "done"} onReset={() => setSound(DEFAULT_SOUND)} resetLabel="Reset to house sound" />
      </CardContent>
    </Card>
  );
}
