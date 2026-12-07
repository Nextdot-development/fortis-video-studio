const bytes = (env: string | undefined, fallback: number) => {
  const n = Number(env);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const GB = 1024 ** 3;
const MB = 1024 ** 2;

export const config = {
  /** Largest file a browser may upload (env MAX_UPLOAD_BYTES). */
  maxUploadBytes: bytes(process.env.MAX_UPLOAD_BYTES, 20 * GB),
  /** Chunk size the browser is asked to use. */
  uploadChunkBytes: 50 * MB,
  /** Hard limit for one chunk request. */
  maxChunkBytes: 100 * MB,
  /** Unfinished uploads older than this are deleted when the app starts. */
  partialMaxAgeMs: 24 * 60 * 60 * 1000,
};
