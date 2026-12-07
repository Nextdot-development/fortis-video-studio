import { cookies } from "next/headers";
import { SESSION_COOKIE, SESSION_DAYS, checkPassword, sessionToken } from "@/lib/auth";

export async function POST(req: Request) {
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  if (!checkPassword(password ?? "")) return Response.json({ error: "Wrong password" }, { status: 401 });
  (await cookies()).set(SESSION_COOKIE, sessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(req.url).protocol === "https:",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  return Response.json({ ok: true });
}
