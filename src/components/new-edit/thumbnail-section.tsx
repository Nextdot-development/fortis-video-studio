"use client";

import { useEffect } from "react";
import { FileDrop } from "@/components/new-edit/file-drop";
import { FormSection } from "@/components/new-edit/form-section";
import { UploadList } from "@/components/new-edit/upload-list";
import { useFileUploads } from "@/hooks/use-file-uploads";
import type { FileRef } from "@/lib/prepare";

/** Recommended thumbnail sizes, shown as a hint. */
export const THUMBNAIL_HINT = "JPG, PNG or WebP · Shorts 1080×1920, long videos 1280×720 or larger";

type Props = { number: number; onChange: (ref: FileRef | null, busy: boolean) => void; /** BG cut: the thumbnail also opens the film as its poster. */ poster?: boolean };

/** Optional thumbnail image for the new edit (Shorts and long videos alike). */
export function ThumbnailSection({ number, onChange, poster = false }: Props) {
  const uploads = useFileUploads("thumbnail");
  const item = uploads.items[0];

  useEffect(() => {
    onChange(item?.result ? { upload: item.result.upload, name: item.result.name } : null, uploads.busy);
  }, [item?.result, uploads.busy, onChange]);

  return (
    <FormSection
      label={`${number}. ${poster ? "Thumbnail and opening poster" : "Thumbnail"}`}
      optional
      description={poster ? "The designed poster (9:16): shown for the first 4.9 s, then the doctor. Without one the film starts on the doctor." : undefined}
    >
      {item ? (
        <UploadList items={uploads.items} onRemove={uploads.remove} />
      ) : (
        <FileDrop compact accept="image/jpeg,image/png,image/webp" label="Choose a thumbnail image" hint={THUMBNAIL_HINT} onFiles={(f) => uploads.add(f.slice(0, 1), true)} />
      )}
    </FormSection>
  );
}
