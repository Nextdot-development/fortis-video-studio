"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import { isAskExpert, isGuard } from "@/lib/edit-kinds";
import { MythFileRow } from "@/components/edit-panel/questions-tab";
import type { Edit } from "@/lib/edits";
import { DEFAULT_SOUND, withDefaults, type Sound } from "@/lib/render/settings";

type Track = { file: string; name: string; duration: number };
type Props = { edit: FullEdit; save: (patch: Partial<Edit>) => Promise<true | string>; reload?: () => void };

const AUTO = "__auto__";
const NONE = "none";
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)} dB`;
const semis = (n: number) => (n === 0 ? "As recorded" : `${n > 0 ? "+" : ""}${n} semitone${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "higher" : "lower"}`);
const toneLabel = (n: number) => (n === 0 ? "As recorded" : `${Math.round(Math.abs(n) * 100)} % ${n > 0 ? "softer" : "brighter"}`);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function SoundTab({ edit, save, reload = () => {} }: Props) {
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
  // Ask the Expert: the question read aloud over the doctor listening.
  const ask = isAskExpert(edit.kind);
  const askVoice = !!(edit.settings as { question?: { voice?: string | null } }).question?.voice;
  const hasQuestionVoice = ask ? askVoice : !!(edit.settings as { myth?: { voice?: string | null } }).myth?.voice;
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

  const voice = !guard && (
    <section className="flex flex-col gap-5">
      <h3 className="text-sm font-semibold">Voice</h3>
      <Toggle id="denoise" label="Remove background noise" checked={sound.denoise} onChange={(v) => set({ denoise: v })} />
      <Row label="Voice level" value={sound.level === 0 ? "Automatic" : `Automatic ${signed(sound.level)}`} ends={["Quieter", "Louder"]}>
        <Slider aria-label="Voice level" min={-6} max={6} step={0.5} value={[sound.level]} onValueChange={([v]) => set({ level: v })} />
      </Row>
      <Row label="Enhance voice" value={sound.enhance === 0 ? "Off" : `${Math.round(sound.enhance * 100)} %`} ends={["Off", "Clearer"]}>
        <Slider aria-label="Enhance voice" min={0} max={1} step={0.05} value={[sound.enhance]} onValueChange={([v]) => set({ enhance: v })} />
      </Row>
      <Row label="Softness" value={toneLabel(sound.tone)} ends={["Brighter", "Softer, warmer"]}>
        <Slider aria-label="Softness" min={-1} max={1} step={0.05} value={[sound.tone]} onValueChange={([v]) => set({ tone: v })} />
      </Row>
      <Row label={myth ? "Doctor's pitch" : "Pitch"} value={semis(sound.pitch)} ends={["Lower", "Higher"]}>
        <Slider aria-label="Pitch" min={-3} max={3} step={0.5} value={[sound.pitch]} onValueChange={([v]) => set({ pitch: v })} />
      </Row>
      {ask && (
        <>
          <MythFileRow
            edit={edit}
            url={`/api/edits/${edit.id}/question`}
            which="voice"
            has={askVoice}
            accept="audio/*,.mp3,.wav,.m4a,.mpeg"
            title="Question voice"
            empty="No question voice yet."
            onChanged={reload}
          >
            <audio controls preload="none" src={`/api/edits/${edit.id}/question?v=${encodeURIComponent(edit.updated_at)}`} className="w-full max-w-md" />
          </MythFileRow>
          <Row label="Question voice pitch" value={semis(sound.questionPitch)} ends={["Lower", "Higher"]}>
            <Slider aria-label="Question voice pitch" min={-6} max={6} step={0.5} value={[sound.questionPitch]} onValueChange={([v]) => set({ questionPitch: v })} disabled={!askVoice} />
          </Row>
        </>
      )}
      {myth && (
        <Row label="Question voice pitch" value={semis(sound.questionPitch)} ends={["Lower", "Higher"]}>
          <Slider aria-label="Question voice pitch" min={-6} max={6} step={0.5} value={[sound.questionPitch]} onValueChange={([v]) => set({ questionPitch: v })} disabled={!hasQuestionVoice} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={matchPitch} disabled={!hasQuestionVoice || pitches === "busy"}>
              {pitches === "busy" ? "Measuring both voices…" : "Match the doctor's pitch"}
            </Button>
            <Button size="sm" variant="outline" onClick={playQuestion} disabled={!hasQuestionVoice}>
              Listen to the questions
            </Button>
          </div>
          {(!hasQuestionVoice || (pitches && pitches !== "busy")) && (
            <p className="mt-1.5 text-13 text-muted-foreground" role="status">
              {!hasQuestionVoice
                ? "Add the question voice in the Questions tab first."
                : pitches && pitches !== "busy" && "doctor" in pitches
                  ? `Doctor about ${pitches.doctor} Hz, question voice about ${pitches.question} Hz: set to ${semis(pitches.match).toLowerCase()}${pitches.reached ? "." : ", as far as it goes while still sounding natural."}`
                  : pitches && pitches !== "busy" && "error" in pitches
                    ? pitches.error
                    : null}
            </p>
          )}
        </Row>
      )}
    </section>
  );

  // Listening, and the music: beside the voice, the player staying in view while the sliders are moved.
  const side = (
    <div className="flex flex-col gap-6 @c2:sticky @c2:top-20 @c2:self-start">
      {!guard && (
        <section className="flex flex-col gap-3 rounded-sm border bg-muted/40 p-4">
          <h3 className="text-sm font-semibold">Listen</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => play(false)}>With these settings</Button>
            <Button size="sm" variant="outline" onClick={() => play(true)}>Original</Button>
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
          <p className="text-xs text-muted-foreground tabular-nums" role="status">
            {listen?.loading
              ? "Preparing… the first time, cleaning the voice takes a while."
              : analysis
                ? `First 15 s, voice only · room noise ${Math.round(analysis.floor)} dB · loudness ${analysis.loudness.toFixed(1)} LUFS`
                : "First 15 s, voice only"}
          </p>
        </section>
      )}
      <section className="flex flex-col gap-5">
        <h3 className="text-sm font-semibold">Music and effects</h3>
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
          <Row label="Music level" value={sound.musicLevel === 0 ? "House mix" : signed(sound.musicLevel)} ends={["Quieter", "Louder"]}>
            <Slider aria-label="Music level" min={-12} max={6} step={0.5} value={[sound.musicLevel]} onValueChange={([v]) => set({ musicLevel: v })} />
          </Row>
        )}
        {!guard && <Toggle id="transition-sound" label="Transition sound" checked={sound.transitionSound} onChange={(v) => set({ transitionSound: v })} />}
      </section>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sound</CardTitle>
      </CardHeader>
      <CardContent>
        {guard && <p className="mb-6 text-13 text-muted-foreground">Music is the only sound of this film: the clips are silent.</p>}
        {/* The voice on one side, listening and the music on the other (the user, 2026-12-22). */}
        <div className={guard ? "max-w-xl" : "grid gap-x-10 gap-y-8 @c2:grid-cols-2"}>
          {voice}
          {side}
        </div>
        <AutosaveBar state={auto} rendered={edit.status === "done"} onReset={() => setSound(DEFAULT_SOUND)} resetLabel="Reset to house sound" />
      </CardContent>
    </Card>
  );
}

/** A slider with its name and value above, and what its two ends do below. */
function Row({ label, value, ends, children }: { label: string; value: string; ends: [string, string]; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex justify-between gap-3">
        <Label>{label}</Label>
        <span className="text-13 text-muted-foreground tabular-nums">{value}</span>
      </div>
      {children}
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-sm border px-3.5 py-2.5">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
