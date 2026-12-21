/** Turns a Google Docs, Sheets or Drive share link into a direct download URL, or null if it is none of them. */
export function googleDownloadUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const sheet = googleSheet(link);
  if (sheet) return sheetUrl(sheet, "xlsx");
  const doc = /^\/document\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(url.pathname);
  if (url.hostname === "docs.google.com" && doc) {
    return `https://docs.google.com/document/d/${doc[1]}/export?format=docx`;
  }
  if (url.hostname === "drive.google.com") {
    const id = /^\/file\/d\/([\w-]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
    if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  }
  return null;
}

type Sheet = { id: string; /** The tab open when the link was copied. */ gid: string | null; /** "Publish to web" link. */ published: boolean };

/** The sheet (and its tab) a Google Sheets link points to, or null. */
export function googleSheet(link: string): Sheet | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const m = /^\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]+)/.exec(url.pathname);
  if (url.hostname !== "docs.google.com" || !m) return null;
  const gid = /(?:^#|[#&?])gid=(\d+)/.exec(url.hash)?.[1] ?? url.searchParams.get("gid");
  return { id: m[2], gid: gid && /^\d+$/.test(gid) ? gid : null, published: !!m[1] };
}

/** Where a sheet downloads from: the Excel file (bold and links kept), or one tab's plain text. */
export function sheetUrl({ id, gid, published }: Sheet, format: "xlsx" | "csv"): string {
  const tab = gid ? `&gid=${gid}` : "";
  return published
    ? `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=${format}${tab}`
    : `https://docs.google.com/spreadsheets/d/${id}/export?format=${format}${tab}`;
}

/** Google Drive file or folder id from any share link, or null. */
export function driveId(link: string): { id: string; folder: boolean } | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)google\.com$/.test(url.hostname)) return null;
  const folder = /\/folders\/([\w-]+)/.exec(url.pathname);
  if (folder) return { id: folder[1], folder: true };
  const file = /\/(?:file|document|presentation|spreadsheets)\/d\/([\w-]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
  return file ? { id: file, folder: false } : null;
}
