import { NextResponse, type NextRequest } from "next/server";
import { getBundle } from "@/db/repo";
import { jsonError, requireSession } from "@/lib/auth/server";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/runs/[id]">) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  const { id } = await ctx.params;
  const b = await getBundle(id);
  return b ? NextResponse.json(b) : jsonError("Run not found", 404);
}
