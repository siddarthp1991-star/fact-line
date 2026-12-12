import { NextResponse, type NextRequest } from "next/server";
import type { UpdateTaskStatus } from "@/lib/model/types";
import { getBundle, persistReview } from "@/db/repo";
import { jsonError, requireSession } from "@/lib/auth/server";
import {
  approveResolution,
  proposeResolution,
  reopenIssue,
  setTaskStatus,
  validateResolution,
  type ResolutionInput,
} from "@/lib/review/review";

type Body =
  | { action: "propose"; issueId: string; input: ResolutionInput }
  | { action: "approve" | "reopen"; issueId: string }
  | { action: "task"; taskId: string; status: UpdateTaskStatus };

/** Apply one review action with the same pure functions the UI uses, then persist the diff. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/runs/[id]/review">) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body) return jsonError("Invalid request");

  const before = await getBundle(id);
  if (!before) return jsonError("Run not found", 404);
  const now = new Date().toISOString();
  let after = before;

  switch (body.action) {
    case "propose": {
      const err = body.input?.verdict ? validateResolution(body.input) : "Pick a verdict.";
      if (err) return jsonError(err);
      after = proposeResolution(before, body.issueId, body.input, s.email, now);
      break;
    }
    case "approve":
      after = approveResolution(before, body.issueId, s.email, now);
      break;
    case "reopen":
      after = reopenIssue(before, body.issueId, s.email, now);
      break;
    case "task":
      if (body.status === "verified") return jsonError("Verified is set by a recrawl, not by hand.");
      after = setTaskStatus(before, body.taskId, body.status, s.email, now);
      break;
    default:
      return jsonError("Unknown action");
  }
  if (after === before) return jsonError("Nothing changed: the issue may have moved on. Reload and try again.", 409);
  await persistReview(before, after);
  return NextResponse.json(after);
}
