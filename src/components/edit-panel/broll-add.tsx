"use client";

import { useEffect, useRef } from "react";
import { DriveLinkInput } from "@/components/new-edit/drive-link-input";
import { FileDrop } from "@/components/new-edit/file-drop";
import { StoredPicker } from "@/components/new-edit/stored-picker";
import { UploadList } from "@/components/new-edit/upload-list";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDriveLink } from "@/hooks/use-drive-link";
import { useFileUploads } from "@/hooks/use-file-uploads";
import type { FileRef } from "@/lib/prepare";
import { STORED } from "@/lib/stored-files";

type Props = {
  onReady: (ref: FileRef) => Promise<boolean>;
  onCancel?: () => void;
  /** A part of the recording rather than b-roll: videos only, uploaded as a recording. */
  recording?: boolean;
};

/** Upload or link a clip, or choose one already in the studio; hands it over as soon as it is ready. */
export function BrollAdd({ onReady, onCancel, recording = false }: Props) {
  const uploads = useFileUploads(recording ? "recording" : "broll");
  const drive = useDriveLink();
  const sent = useRef<string | null>(null);
  const item = uploads.items[0];

  useEffect(() => {
    const ref: FileRef | null = item?.result ? { upload: item.result.upload, name: item.result.name } : null;
    if (ref && sent.current !== ref.upload) {
      sent.current = ref.upload;
      void onReady(ref);
    }
  }, [item?.result, onReady]);

  return (
    <Tabs defaultValue="upload" className="gap-3">
      <div className="flex items-center gap-2">
        <TabsList>
          <TabsTrigger value="upload">Upload</TabsTrigger>
          <TabsTrigger value="drive">Drive link</TabsTrigger>
          <TabsTrigger value="stored">From Uploads</TabsTrigger>
        </TabsList>
        {onCancel && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <TabsContent value="upload">
        {item ? (
          <UploadList items={uploads.items} onRemove={uploads.remove} />
        ) : (
          <FileDrop
            compact
            accept={recording ? "video/*,.mp4,.mov,.mxf,.mts" : "video/*,image/*"}
            label={recording ? "Choose a video" : "Choose a video or photo"}
            hint={recording ? "MP4 or MOV" : "JPG, PNG, MP4, MOV"}
            onFiles={(f) => uploads.add(f, true)}
          />
        )}
      </TabsContent>
      <TabsContent value="stored">
        <StoredPicker
          kind={recording ? "recording" : "broll"}
          onPick={(f) => {
            const upload = `${STORED}${f.id}`;
            // A second click while it is being taken in does nothing.
            if (sent.current === upload) return;
            sent.current = upload;
            void onReady({ upload, name: f.name }).then((ok) => {
              if (!ok) sent.current = null;
            });
          }}
        />
      </TabsContent>
      <TabsContent value="drive" className="space-y-3">
        <DriveLinkInput drive={drive} compact />
        {drive.ready && (
          <Button size="sm" variant="outline" onClick={() => void onReady({ driveUrl: drive.url })}>
            Use this file
          </Button>
        )}
      </TabsContent>
    </Tabs>
  );
}
