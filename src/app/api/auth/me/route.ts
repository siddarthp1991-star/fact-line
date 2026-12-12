import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/server";

export async function GET(req: NextRequest) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  return NextResponse.json(s);
}
