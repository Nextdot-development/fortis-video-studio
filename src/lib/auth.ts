import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "studio_session";
export const SESSION_DAYS = 30;

export const passwordRequired = () => !!process.env.STUDIO_PASSWORD;

/** The session value is derived from the password, so changing the password signs everyone out. */
export function sessionToken(password = process.env.STUDIO_PASSWORD ?? ""): string {
  return createHmac("sha256", password).update("video-studio-session-v1").digest("hex");
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function checkPassword(input: string): boolean {
  return passwordRequired() && same(input, process.env.STUDIO_PASSWORD!);
}

export function validSession(cookieValue: string | undefined): boolean {
  if (!passwordRequired()) return true;
  return !!cookieValue && same(cookieValue, sessionToken());
}

/** For routes the proxy skips (uploads): returns a 401 response when not signed in. */
export function requireSession(req: { cookies: { get(name: string): { value: string } | undefined } }): Response | null {
  return validSession(req.cookies.get(SESSION_COOKIE)?.value) ? null : Response.json({ error: "Sign in first" }, { status: 401 });
}
