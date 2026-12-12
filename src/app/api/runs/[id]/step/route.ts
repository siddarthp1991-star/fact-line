import { NextResponse, type NextRequest } from "next/server";
import { crawlRepo } from "@/db/repo";
import { step } from "@/lib/pipeline/job";
import { requireSession } from "@/lib/auth/server";

// Each step does at most a few page fetches plus parallel LLM extraction
export const maxDuration = 300;

export async function POST(req: NextRequest, ctx: RouteContext<"/api/runs/[id]/step">) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  const { id } = await ctx.params;
  try {
    return NextResponse.json(await step(crawlRepo, id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
