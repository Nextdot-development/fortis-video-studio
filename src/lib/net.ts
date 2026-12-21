import { lookup } from "node:dns/promises";

/**
 * Internet checks for work that needs Google Drive or Docs (the app itself works offline, 2026-12-18). A download that
 * fails because the computer is offline waits for the internet and starts again, instead of failing the edit.
 */

export const OFFLINE_MESSAGE = "No internet connection.";

export class OfflineError extends Error {
  constructor(message = OFFLINE_MESSAGE) {
    super(message);
  }
}

const NET_CODES = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET/;

/** The error came from not reaching the internet (no connection, no DNS), not from the file or the link. */
export function isOffline(err: unknown): boolean {
  if (err instanceof OfflineError) return true;
  for (let e = err as { code?: string; message?: string; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (NET_CODES.test(e.code ?? "") || NET_CODES.test(e.message ?? "")) return true;
    if (e.message === "fetch failed" && !e.cause) return true;
  }
  return false;
}

/** Whether Google can be reached now (a name lookup, at most 5 s). */
export async function online(): Promise<boolean> {
  const timeout = new Promise<false>((r) => setTimeout(() => r(false), 5000).unref?.());
  return Promise.race([lookup("www.google.com").then(() => true, () => false), timeout]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `work`; while it fails for want of the internet, calls `waiting` and tries again once the internet is back
 * (checked every `every` ms). Any other failure is thrown as it is.
 */
export async function whenOnline<T>(work: () => Promise<T>, waiting: () => void, every = 20_000, back: () => Promise<boolean> = online): Promise<T> {
  for (;;) {
    try {
      return await work();
    } catch (err) {
      if (!isOffline(err)) throw err;
      waiting();
      do await sleep(every);
      while (!(await back()));
    }
  }
}
