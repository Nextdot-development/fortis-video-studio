"use client";

import { FolderOpen, Link2, Upload } from "lucide-react";
import { DriveImportStatus } from "@/components/new-edit/drive-import-status";
import { DriveLinksInput } from "@/components/new-edit/drive-links-input";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { RawLinkBanner } from "@/components/new-edit/raw-link-banner";
import { StoredPicker } from "@/components/new-edit/stored-picker";
import { UploadList } from "@/components/new-edit/upload-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { useDriveImport } from "@/hooks/use-drive-import";
import type { useDriveLinks } from "@/hooks/use-drive-links";
import type { useFileUploads } from "@/hooks/use-file-uploads";

/** `stored`: a file already in the studio. */
export type RecordingMode = "upload" | "drive" | "stored";

type Props = {
  mode: RecordingMode;
  onMode: (m: RecordingMode) => void;
  uploads: ReturnType<typeof useFileUploads>;
  drive: ReturnType<typeof useDriveLinks>;
  suggestedLink: string | null;
  /** The Drive download started by Import (or Download now). */
  imp: ReturnType<typeof useDriveImport>;
};

export function RecordingSection({ mode, onMode, uploads, drive, suggestedLink, imp }: Props) {
  // While a Drive download runs (or has finished), it is the recording; stopping it brings the choices back.
  if (imp.job || imp.starting || imp.error)
    return (
      <FormSection label="1. Raw recording">
        <DriveImportStatus imp={imp} onCancel={() => void imp.cancel()} />
      </FormSection>
    );
  return (
    <FormSection label="1. Raw recording">
      {suggestedLink && <RawLinkBanner link={suggestedLink} onImport={() => void imp.start(suggestedLink)} />}
      <Tabs value={mode} onValueChange={(v) => onMode(v as RecordingMode)} className="gap-3">
        <TabsList>
          <TabsTrigger value="upload">
            <Upload /> Upload
          </TabsTrigger>
          <TabsTrigger value="drive">
            <Link2 /> Google Drive
          </TabsTrigger>
          <TabsTrigger value="stored">
            <FolderOpen /> From Uploads
          </TabsTrigger>
        </TabsList>
        <TabsContent value="upload" className="space-y-3">
          <FileDrop
            accept="video/*,.mp4,.mov,.mxf,.mts"
            multiple
            label="Drop the recording here (or several parts), or click to browse"
            hint="MP4 or MOV · several parts are joined in order"
            onFiles={(files) => uploads.add(files)}
          />
          <UploadList items={uploads.items} onRemove={uploads.remove} onMove={uploads.move} />
        </TabsContent>
        {/* Chosen files join the uploaded ones, in the same list. */}
        <TabsContent value="stored" className="space-y-3">
          <UploadList items={uploads.items} onRemove={uploads.remove} onMove={uploads.move} />
          <StoredPicker kind="recording" picked={uploads.stored} onPick={(f) => uploads.addStored(f)} />
        </TabsContent>
        <TabsContent value="drive">
          <DriveLinksInput drive={drive} onDownload={() => void imp.start(drive.urls)} />
        </TabsContent>
      </Tabs>
    </FormSection>
  );
}
