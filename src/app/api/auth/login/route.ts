import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { SESSION_COOKIE, SESSION_DAYS, signSession } from "@/lib/auth/session";
import { jsonError } from "@/lib/auth/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = body?.email?.trim().toLowerCase();
  if (!email || !body?.password) return jsonError("Enter your email and password.");

  const [user] = await db().select().from(schema.users).where(eq(schema.users.email, email));
  // Compare against a dummy hash when the user is unknown so timing does not reveal accounts
  const ok = await bcrypt.compare(body.password, user?.passwordHash ?? "$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!user || !ok) return jsonError("Email or password is incorrect.", 401);

  const token = await signSession({ email: user.email, name: user.name, role: user.role === "admin" ? "admin" : "reviewer" });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  return res;
}
