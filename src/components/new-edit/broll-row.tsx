"use client";

import { useEffect, useRef, useState } from "react";
import { FolderOpen, Link2, Upload } from "lucide-react";
import { DriveLinkInput } from "@/components/new-edit/drive-link-input";
import { StoredPicker } from "@/components/new-edit/stored-picker";
import { UploadList } from "@/components/new-edit/upload-list";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDriveLink } from "@/hooks/use-drive-link";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { formatTime } from "@/lib/plan/time";
import type { FileRef } from "@/lib/prepare";

/** `cue`: what the slide shows, in the planning document's words ("Diabetes"), used to pick a clip by its name. */
/** `titleCard`: the slide is the picture in a long video's title card frame (Centre OST). */
export type SlideInfo = { number: number; from: number; to: number | null; label: string | null; popup: boolean; context: string; cue?: string | null; titleCard?: boolean };
export type FolderFile = { id: string; name: string };

const NONE = "none";
const UPLOAD = "upload";
const LINK = "link";
const driveFileUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;

type Props = {
  slide: SlideInfo;
  /** Files in the b-roll folder linked from the planning document. */
  folder: FolderFile[];
  /** Folder file picked automatically for this slide, if any. */
  suggested: string | null;
  onChange: (number: number, ref: FileRef | null, busy: boolean) => void;
};

/** One slide: no clip (the doctor stays on screen), a file from the planning document's folder, an upload or a link. */
export function BrollRow({ slide, folder, suggested, onChange }: Props) {
  const uploads = useFileUploads("broll");
  const drive = useDriveLink();
  const input = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<string>(suggested ? `drive:${suggested}` : NONE);
  const [picked, setPicked] = useState(!!suggested);
  // A suggestion that arrives after the folder loads applies until the editor picks something themselves.
  const shown = !picked && suggested ? `drive:${suggested}` : choice;
  const item = uploads.items[0];
  const [browsing, setBrowsing] = useState(false);

  useEffect(() => {
    if (shown.startsWith("drive:upload:")) {
      // A page of a Canva download, already unpacked on the server.
      const upload = shown.slice(13);
      onChange(slide.number, { upload, name: folder.find((f) => f.id === `upload:${upload}`)?.name ?? upload }, false);
    } else if (shown.startsWith("drive:")) onChange(slide.number, { driveUrl: driveFileUrl(shown.slice(6)) }, false);
    else if (shown === UPLOAD) onChange(slide.number, item?.result ? { upload: item.result.upload, name: item.result.name } : null, uploads.busy);
    else if (shown === LINK) onChange(slide.number, drive.ready ? { driveUrl: drive.url } : null, drive.checking);
    else onChange(slide.number, null, false);
  }, [shown, item?.result, uploads.busy, drive.ready, drive.url, drive.checking, slide.number, onChange, folder]);

  const choose = (v: string) => {
    setPicked(true);
    setChoice(v);
  };
  const time = `${formatTime(slide.from)}${slide.to !== null ? `–${formatTime(slide.to)}` : ""}`;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{slide.titleCard ? "Title card" : `Slide ${slide.number}`}</p>
          <p className="text-13 text-muted-foreground tabular-nums" title={slide.context}>
            {time}
          </p>
        </div>
        <Select value={shown} onValueChange={choose}>
          <SelectTrigger aria-label={slide.titleCard ? `Picture for the title card (slide ${slide.number})` : `Clip for slide ${slide.number}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{slide.titleCard ? "No picture: the title alone" : "No clip: show the speaker"}</SelectItem>
            {folder.map((f) => (
              <SelectItem key={f.id} value={`drive:${f.id}`}>
                {f.name}
              </SelectItem>
            ))}
            {item && <SelectItem value={UPLOAD}>{item.name}{uploads.stored.length ? "" : " (uploaded)"}</SelectItem>}
            {(drive.url || shown === LINK) && <SelectItem value={LINK}>Drive link</SelectItem>}
          </SelectContent>
        </Select>
        <div className="col-start-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
            <Upload /> Upload
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => choose(LINK)}>
            <Link2 /> Link
          </Button>
          <Button type="button" size="sm" variant="ghost" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}>
            <FolderOpen /> From Uploads
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          accept="video/*,image/*"
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) {
              if (item) uploads.remove(item.key);
              uploads.add(files.slice(0, 1), true);
              choose(UPLOAD);
            }
            e.target.value = "";
          }}
        />
      </div>
      {browsing && (
        <div className="@c2:pl-[100px]">
          <StoredPicker
            kind="broll"
            picked={shown === UPLOAD ? uploads.stored : []}
            onPick={(f) => {
              uploads.addStored(f, true);
              choose(UPLOAD);
              setBrowsing(false);
            }}
          />
        </div>
      )}
      {shown === UPLOAD && item && (
        <div className="@c2:pl-[100px]">
          <UploadList items={uploads.items} onRemove={(k) => (uploads.remove(k), choose(NONE))} />
        </div>
      )}
      {shown === LINK && (
        <div className="@c2:pl-[100px]">
          <DriveLinkInput drive={drive} label={`Drive link for slide ${slide.number}`} compact />
        </div>
      )}
    </div>
  );
}
