import { rm } from "node:fs/promises";
import { unpackCanva } from "@/lib/media/canva";
import { downloadDriveFile, resolveDriveLink } from "@/lib/media/drive";
import { isOffline, OfflineError } from "@/lib/net";
import type { CanvaPage } from "@/lib/plan/canva-match";
import { newPath } from "@/lib/storage";
import { uploadPath, type FileRef } from "@/lib/prepare";

/** A Canva download given as an upload or a Google Drive link to the zip: its pages, unpacked into storage/uploads. */
export async function canvaPages(ref: FileRef): Promise<CanvaPage[]> {
  let zip: string;
  if ("upload" in ref) zip = await uploadPath(ref.upload);
  else {
    try {
      const [file] = await resolveDriveLink(ref.driveUrl);
      zip = await newPath("uploads", ".zip");
      await downloadDriveFile(file.id, zip);
    } catch (err) {
      if (isOffline(err)) throw new OfflineError("No internet connection: the Canva download on Google Drive can be fetched once the computer is back online. Or upload the zip itself.");
      throw err;
    }
  }
  try {
    return await unpackCanva(zip);
  } finally {
    // The pages are kept; the zip itself is not needed any more.
    await rm(zip, { force: true });
  }
}
