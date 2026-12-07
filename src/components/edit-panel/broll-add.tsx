"use client";

import { useEffect, useRef } from "react";
import { DriveLinkInput } from "@/components/new-edit/drive-link-input";
import { FileDrop } from "@/components/new-edit/file-drop";
import { UploadList } from "@/components/new-edit/upload-list";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDriveLink } from "@/hooks/use-drive-link";
import { useFileUploads } from "@/hooks/use-file-uploads";
import type { FileRef } from "@/lib/prepare";

type Props = { onReady: (ref: FileRef) => Promise<boolean>; onCancel?: () => void };

/** Upload or link a clip; hands it over as soon as it is ready. */
export function BrollAdd({ onReady, onCancel }: Props) {
  const uploads = useFileUploads("broll");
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
          <FileDrop compact accept="video/*,image/*" label="Choose a video or photo" hint="JPG, PNG, MP4, MOV" onFiles={(f) => uploads.add(f, true)} />
        )}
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
