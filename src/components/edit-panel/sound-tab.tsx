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
import type { Edit } from "@/lib/edits";
import { VOICE_TARGET_LUFS } from "@/lib/media/voice-target";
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
  const target = edit.format === "long" ? VOICE_TARGET_LUFS.long : VOICE_TARGET_LUFS.short;

  useEffect(() => {
    fetch("/api/brand")
      .then((r) => r.json())
      .then((b) => setTracks(b.music ?? []))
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
  const musicValue = sound.music === null ? AUTO : sound.music;
  const track = tracks.find((t) => t.file === sound.music);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sound</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex max-w-2xl flex-col gap-6">
          <div>
            <div className="mb-2 flex justify-between">
              <Label>Voice level</Label>
              <span className="text-13 text-muted-foreground tabular-nums">{sound.level === 0 ? "Automatic" : `Automatic ${signed(sound.level)}`}</span>
            </div>
            <Slider aria-label="Voice level" min={-6} max={6} step={0.5} value={[sound.level]} onValueChange={([v]) => set({ level: v })} />
            <p className="mt-1.5 text-13 text-muted-foreground">
              The voice is set to the house loudness by itself ({target + sound.level} LUFS): a low voice is raised, a loud one brought down. It is
              raised only as far as it can go without breaking up, so a very quiet recording may stay a little under.
            </p>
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
              <p className="text-13 text-muted-foreground">Takes out background noise (fans, AC, traffic, hum) and keeps the voice natural.</p>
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
            <p className="mt-1.5 text-13 text-muted-foreground">Moves the voice up or down while keeping it natural and in step with the lips. Small changes sound best.</p>
          </div>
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
              <p className="text-13 text-muted-foreground">A short whoosh with the light flash wherever the film cuts between the doctor and b-roll.</p>
            </div>
            <Switch id="transition-sound" checked={sound.transitionSound} onCheckedChange={(v) => set({ transitionSound: v })} />
          </div>
          <Field label="Background music" htmlFor="music">
            <Select value={musicValue} onValueChange={(v) => set({ music: v === AUTO ? null : v })}>
              <SelectTrigger id="music">
                <SelectValue>{musicValue === AUTO ? "Automatic (a track long enough for the film)" : musicValue === NONE ? "No music" : (track?.name ?? sound.music)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>Automatic (a track long enough for the film)</SelectItem>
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
                0 dB is the house mix: 9 dB under the voice{edit.format === "short" ? ", rising on the end screen" : ""}.
              </p>
            </div>
          )}
        </div>
        <AutosaveBar state={auto} rendered={edit.status === "done"} onReset={() => setSound(DEFAULT_SOUND)} resetLabel="Reset to house sound" />
      </CardContent>
    </Card>
  );
}
