"use client";
import { isGuard, isPatientSpeaks } from "@/lib/edit-kinds";

import { useEffect, useState } from "react";
import { BrollTab } from "@/components/edit-panel/broll-tab";
import { ColourTab } from "@/components/edit-panel/colour-tab";
import { CutsTab } from "@/components/edit-panel/cuts-tab";
import { FilmTab } from "@/components/edit-panel/film-tab";
import { FramingTab } from "@/components/edit-panel/framing-tab";
import { QuestionsTab } from "@/components/edit-panel/questions-tab";
import { SoundTab } from "@/components/edit-panel/sound-tab";
import { TributeTab } from "@/components/edit-panel/tribute-tab";
import { ZoomCard } from "@/components/edit-panel/zoom-card";
import { TextTab } from "@/components/edit-panel/text-tab";
import { PreviewProvider } from "@/components/edit/edit-preview";
import { TitleCardPictures } from "@/components/edit-panel/title-card-pictures";
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { useEdit } from "@/hooks/use-edit";
import { cutsOf } from "@/lib/render/cuts";
import { effectiveColour, withDefaults } from "@/lib/render/settings";
import type { Timeline } from "@/lib/render/timeline";

const TABS = ["film", "tribute", "questions", "cuts", "broll", "text", "framing", "colour", "sound"] as const;
type Tab = (typeof TABS)[number];

type Props = Pick<ReturnType<typeof useEdit>, "save" | "send" | "reload"> & {
  edit: NonNullable<ReturnType<typeof useEdit>["edit"]>;
  /** Keep the open tab in the URL hash (full page only). */
  hash?: boolean;
  /** The preview beside the tabs (full page only, 2026-12-22). */
  preview?: boolean;
};

export function EditTabs({ edit, save, send, reload, hash, preview: withPreview = false }: Props) {
  const [tab, setTabState] = useState<Tab>("film");
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => {
      const h = window.location.hash.slice(1) as Tab;
      if (TABS.includes(h)) setTabState(h);
    }, 0);
    return () => clearTimeout(t);
  }, [hash]);
  const setTab = (value: string) => {
    setTabState(value as Tab);
    if (hash) window.history.replaceState(null, "", `#${value}`);
  };

  const timeline = edit.timeline as Timeline | null;
  const ready = edit.status !== "preparing" && !!edit.recording;
  const locked = edit.status === "rendering";
  const look = withDefaults(edit.settings as never);
  const graded = Object.values(effectiveColour(look.colour)).some((v) => Math.abs(v) > 0.001) || look.colour.smooth > 0;
  const framed = look.framing.zoom !== 1 || look.framing.x !== 0.5 || look.framing.y !== 0.5;
  // Myth vs Fact has a Questions tab and no on-screen text (subtitles come from the speech); the others the reverse.
  const myth = edit.kind === "myth-fact";
  // BG cut has word-by-word captions from the speech, so no on-screen text either.
  // Guard of Honour: its lines and clips in one tab; nothing said, so no cuts by word, b-roll or on-screen text.
  const guard = isGuard(edit.kind);
  const shown = TABS.filter((t) => (t === "tribute" ? guard : guard && ["questions", "cuts", "broll", "text"].includes(t) ? false : t === "questions" ? myth : t === "text" ? !myth && edit.kind !== "bg-cut" && !isPatientSpeaks(edit.kind) : true));
  const counts: Partial<Record<Tab, string | number>> = {
    questions: timeline?.myth?.cards.filter((c) => c.kind === "question").length,
    cuts: timeline && edit.recording?.duration ? cutsOf(timeline.segments, edit.recording.duration).length : undefined,
    broll: edit.brolls.filter((b) => b.path).length,
    text: timeline?.panels.length,
    framing: framed ? "on" : undefined,
    colour: graded ? "on" : undefined,
  };
  const labels: Record<Tab, string> = {
    film: "Film",
    tribute: "Tribute",
    questions: "Questions",
    cuts: "Cuts",
    broll: "B-roll",
    text: "On-screen text",
    framing: "Framing",
    colour: "Colour",
    sound: "Sound",
  };

  return (
    // The preview beside the tabs where there is room, else above them (2026-12-22); none in the side panel.
    <PreviewProvider edit={edit} off={!withPreview}>
      {(preview) => (
        <div className="@container">
          <div className={withPreview ? "grid gap-6 @[900px]:grid-cols-[minmax(0,1fr)_400px]" : ""}>
            <div className="min-w-0 @[900px]:order-1">
                <Tabs value={tab} onValueChange={setTab}>
                  <TabsList aria-label="Edit sections">
                    {shown.map((t) => (
                      <TabsTrigger key={t} value={t} disabled={t !== "film" && (!ready || locked)}>
                        {labels[t]}
                        {counts[t] !== undefined && <TabCount>{counts[t]}</TabCount>}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContent value="film">
                    <FilmTab edit={edit} onChanged={reload} save={save} />
                  </TabsContent>
                  {ready && (
                    <>
                      {guard && (
                        <TabsContent value="tribute">
                          <TributeTab key={edit.recording?.id} edit={edit} save={save} />
                        </TabsContent>
                      )}
                      {myth && (
                        <TabsContent value="questions">
                          <QuestionsTab edit={edit} save={save} onChanged={reload} />
                        </TabsContent>
                      )}
                      <TabsContent value="cuts">
                        <CutsTab edit={edit} save={save} reload={reload} />
                      </TabsContent>
                      <TabsContent value="broll">
                        <BrollTab edit={edit} send={send} />
                      </TabsContent>
                      <TabsContent value="text" className="flex flex-col gap-6">
                        {/* Long videos: the title cards' pictures, kept apart from the b-roll. */}
                        {edit.format === "long" && edit.kind !== "testimonial-doctor-long" && <TitleCardPictures edit={edit} send={send} />}
                        <TextTab edit={edit} save={save} />
                      </TabsContent>
                      <TabsContent value="framing" className="flex flex-col gap-6">
                        {edit.kind === "bg-cut" && <ZoomCard edit={edit} save={save} />}
                        <FramingTab edit={edit} save={save} />
                      </TabsContent>
                      <TabsContent value="colour">
                        <ColourTab edit={edit} save={save} />
                      </TabsContent>
                      <TabsContent value="sound">
                        <SoundTab edit={edit} save={save} reload={reload} />
                      </TabsContent>
                    </>
                  )}
                </Tabs>
            </div>
            {withPreview && <aside className="min-w-0 @[900px]:order-2 @[900px]:sticky @[900px]:top-20 @[900px]:self-start">{preview}</aside>}
          </div>
        </div>
      )}
    </PreviewProvider>
  );
}
