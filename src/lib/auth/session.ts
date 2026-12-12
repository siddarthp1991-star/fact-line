/**
 * Signed session cookie (HS256 JWT via jose). Edge-safe: used by proxy.ts too.
 */
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "factline_session";
export const SESSION_DAYS = 7;

export interface Session {
  email: string;
  name: string;
  role: "admin" | "reviewer";
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET is missing or too short");
  return new TextEncoder().encode(s);
}

export async function signSession(session: Session): Promise<string> {
  return new SignJWT({ name: session.name, role: session.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.email)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
}

export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      email: payload.sub,
      name: String(payload.name ?? payload.sub),
      role: payload.role === "admin" ? "admin" : "reviewer",
    };
  } catch {
    return null;
  }
}
