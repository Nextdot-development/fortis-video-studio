/** Files already in the studio offered again ("From Uploads"). Safe in the browser; the rest is stored.ts. */

/** An `upload` starting with this is a file already in storage, not a new upload: "stored:broll/…". */
export const STORED = "stored:";

export type ReusableFile = {
  /** The file's path inside storage (forward slashes). */
  id: string;
  name: string;
  size: number;
  modified: number;
  /** The edits it is in; null when none. */
  usedIn: string | null;
  duration: number | null;
  photo: boolean;
};
