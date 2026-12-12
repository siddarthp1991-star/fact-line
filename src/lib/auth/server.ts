import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession, type Session } from "./session";

/** For route handlers: the session, or a 401 response to return. */
export async function requireSession(req: NextRequest): Promise<Session | NextResponse> {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  return session;
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
