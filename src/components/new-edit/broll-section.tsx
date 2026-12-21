"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2, Presentation } from "lucide-react";
import { BrollRow, type FolderFile, type SlideInfo } from "@/components/new-edit/broll-row";
import { FormSection } from "@/components/new-edit/form-section";
import { Button } from "@/components/ui/button";
import { isMedia, matchFolder, slideLinks } from "@/lib/plan/broll-match";
import { driveId } from "@/lib/plan/google";
import { pageLabel, pagesToSlides, type CanvaPage } from "@/lib/plan/canva-match";
import { uploadFile } from "@/lib/client/upload";
import type { FileRef } from "@/lib/prepare";

type Props = {
  slides: SlideInfo[];
  /** B-roll links in the planning document: a folder of clips, and/or one link per slide. */
  links: { label: string; url: string }[];
  onChange: (number: number, ref: FileRef | null, busy: boolean) => void;
};

/**
 * One row per slide in the planning document. Clips come from links labelled with their slide ("Slide 2"), and from
 * the b-roll folder (matched by name). Each clip is used for one slide only.
 */
export function BrollSection({ slides, links, onChange, number = 4, titles = false }: Props & { number?: number; /** The title cards' pictures (long videos), not b-roll. */ titles?: boolean }) {
  const brollLink = links.find((l) => driveId(l.url)?.folder)?.url ?? null;
  const [folder, setFolder] = useState<{ link: string; files: FolderFile[] | null; error: string | null } | null>(null);
  const isFolder = !!brollLink && /\/folders\//.test(brollLink);

  useEffect(() => {
    if (!brollLink || !isFolder) return;
    let live = true;
    fetch("/api/drive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: brollLink, deep: true }) })
      .then(async (r) => {
        const body = await r.json();
        if (live) setFolder({ link: brollLink, files: r.ok ? body.files : [], error: r.ok ? null : body.error });
      })
      .catch(() => live && setFolder({ link: brollLink, files: [], error: "The b-roll folder could not be opened." }));
    return () => {
      live = false;
    };
  }, [brollLink, isFolder]);

  const current = folder?.link === brollLink ? folder : null;
  // Only videos and photos are offered; subfolders are looked into ("Slide 2 / clip.mp4").
  const files = useMemo(() => (current?.files ?? []).filter((f) => isMedia(f.name)), [current?.files]);
  const linked = useMemo(
    () =>
      slideLinks(
        links,
        slides.map((s) => s.number),
        (url) => {
          const d = driveId(url);
          return d && !d.folder ? d.id : null;
        },
      ),
    [links, slides],
  );
  const match = useMemo(() => {
    // Slides with their own link keep it; the folder fills the rest, never reusing a linked clip.
    const rest = slides.map((s) => s.number).filter((n) => !linked.picks[n]);
    const taken = new Set(Object.values(linked.picks));
    const cues = Object.fromEntries(slides.flatMap((s) => (s.cue ? [[s.number, s.cue]] : [])));
    const m = matchFolder(
      files.filter((f) => !taken.has(f.id)),
      rest,
      cues,
    );
    return { picks: { ...m.picks, ...linked.picks }, byOrder: m.byOrder };
  }, [files, slides, linked]);
  // A Canva download (a zip, one file per page): page n offered to the n-th slide, before the folder's picks.
  const canvaInput = useRef<HTMLInputElement>(null);
  const [canva, setCanva] = useState<{ busy: string | null; pages: CanvaPage[]; error: string | null }>({ busy: null, pages: [], error: null });
  const addCanva = async (zip: File) => {
    setCanva({ busy: "Uploading the Canva download…", pages: [], error: null });
    try {
      const up = await uploadFile(zip, (f) => setCanva((c) => ({ ...c, busy: `Uploading the Canva download · ${Math.round(f * 100)}%` })), undefined, "canva");
      setCanva((c) => ({ ...c, busy: "Reading the pages…" }));
      const r = await fetch("/api/canva", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file: { upload: up.upload, name: up.name } }) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error);
      setCanva({ busy: null, pages: body.pages, error: null });
    } catch (err) {
      setCanva({ busy: null, pages: [], error: (err as Error).message });
    }
  };
  const fromCanva = useMemo(() => pagesToSlides(canva.pages, slides.map((s) => s.number)), [canva.pages, slides]);
  const canvaFiles = useMemo(() => canva.pages.map((p) => ({ id: `upload:${p.upload}`, name: pageLabel(p) })), [canva.pages]);
  const offered = useMemo(() => [...canvaFiles, ...linked.files, ...files.filter((f) => !linked.files.some((l) => l.id === f.id))], [canvaFiles, linked, files]);
  const suggestion = (n: number) => (fromCanva.picks[n] ? `upload:${fromCanva.picks[n].upload}` : null);
  const loading = isFolder && !current;

  return (
    <FormSection
      label={`${number}. ${titles ? "Title card pictures" : "B-roll clips"}`}
      optional
      description={titles ? "The picture in the frame beside each title (Centre OST). Without one, the title shows alone." : undefined}
      action={
        !titles && (
          <div className="flex gap-1">
            {slides.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => canvaInput.current?.click()} disabled={!!canva.busy}>
                <Presentation /> Add a Canva download
              </Button>
            )}
            {brollLink && (
              <Button variant="ghost" size="sm" asChild>
                <a href={brollLink} target="_blank" rel="noreferrer">
                  <ExternalLink /> Open folder
                </a>
              </Button>
            )}
          </div>
        )
      }
    >
      <input
        ref={canvaInput}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void addCanva(f);
          e.target.value = "";
        }}
      />
      {!titles && canva.busy && (
        <p className="flex items-center gap-2 text-13 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> {canva.busy}
        </p>
      )}
      {!titles && canva.error && <p className="text-13 text-destructive-hover">{canva.error}</p>}
      {!titles && canva.pages.length > 0 && (
        <p className="text-13 text-muted-foreground">
          Canva: {canva.pages.length} page{canva.pages.length > 1 ? "s" : ""} ({canva.pages.filter((p) => p.kind === "photo").length} picture
          {canva.pages.filter((p) => p.kind === "photo").length === 1 ? "" : "s"}), given to the slides in order: page 1 to the first slide, and so on.
          {fromCanva.extraPages > 0 ? ` ${fromCanva.extraPages} page${fromCanva.extraPages > 1 ? "s are" : " is"} left over.` : ""}
          {fromCanva.slidesWithout.length > 0 ? ` No page for slide ${fromCanva.slidesWithout.join(", ")}.` : ""} Check each one.
        </p>
      )}
      {loading && !titles && (
        <p className="flex items-center gap-2 text-13 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Reading the b-roll folder from the planning document…
        </p>
      )}
      {current?.error && !titles && <p className="text-13 text-destructive-hover">{current.error} Upload the clips instead.</p>}
      {current && !current.error && files.length > 0 && !titles && (
        <p className="text-13 text-muted-foreground">
          {files.length} clip{files.length > 1 ? "s" : ""} in the b-roll folder.{" "}
          {match.byOrder
            ? "No file names have slide numbers, so they are given to the slides in folder order. Check each one."
            : Object.keys(match.picks).length
              ? `${Object.keys(match.picks).length} picked by their names; each clip is used once.`
              : "None are named after a slide: choose a clip for each slide."}
        </p>
      )}
      {slides.length ? (
        <div className="flex flex-col gap-3">
          {slides.map((s) => (
            <BrollRow
              // A new Canva download offers its pages afresh.
              key={`${s.number}-${canva.pages[0]?.upload ?? ""}`}
              slide={s}
              folder={offered}
              suggested={suggestion(s.number) ?? (titles && match.byOrder ? (linked.picks[s.number] ?? null) : (match.picks[s.number] ?? null))}
              onChange={onChange}
            />
          ))}
        </div>
      ) : (
        <p className="text-13 text-muted-foreground">The planning document names no slides, so the film shows the speaker throughout.</p>
      )}
    </FormSection>
  );
}
