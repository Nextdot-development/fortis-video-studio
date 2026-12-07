"use client";

import { Link2, Upload } from "lucide-react";
import { DriveImportStatus } from "@/components/new-edit/drive-import-status";
import { DriveLinkInput } from "@/components/new-edit/drive-link-input";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { RawLinkBanner } from "@/components/new-edit/raw-link-banner";
import { UploadList } from "@/components/new-edit/upload-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { useDriveImport } from "@/hooks/use-drive-import";
import type { useDriveLink } from "@/hooks/use-drive-link";
import type { useFileUploads } from "@/hooks/use-file-uploads";

type Props = {
  mode: "upload" | "drive";
  onMode: (m: "upload" | "drive") => void;
  uploads: ReturnType<typeof useFileUploads>;
  drive: ReturnType<typeof useDriveLink>;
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
      <Tabs value={mode} onValueChange={(v) => onMode(v as "upload" | "drive")} className="gap-3">
        <TabsList>
          <TabsTrigger value="upload">
            <Upload /> Upload
          </TabsTrigger>
          <TabsTrigger value="drive">
            <Link2 /> Google Drive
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
        <TabsContent value="drive">
          <DriveLinkInput drive={drive} label="Drive file or folder link" onDownload={() => void imp.start(drive.url)} />
        </TabsContent>
      </Tabs>
    </FormSection>
  );
}
