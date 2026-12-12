import { NextResponse, type NextRequest } from "next/server";
import { createRun, listDomains } from "@/db/repo";
import { jsonError, requireSession } from "@/lib/auth/server";
import { USER_AGENT } from "@/lib/pipeline/http";

/**
 * If brightedge.com redirects to www.brightedge.com (or the reverse), crawl the host the site actually serves.
 * Only www/bare switches are accepted; any other redirect keeps the typed host.
 */
async function canonicalHost(hostname: string): Promise<string> {
  try {
    const res = await fetch(`https://${hostname}/`, {
      method: "HEAD",
      redirect: "follow",
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    const final = new URL(res.url).hostname.toLowerCase();
    const bare = (h: string) => h.replace(/^www\./, "");
    return bare(final) === bare(hostname) ? final : hostname;
  } catch {
    return hostname;
  }
}

export async function GET(req: NextRequest) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  return NextResponse.json(await listDomains());
}

/** Add a domain (or re-crawl an existing one): creates a queued run. */
export async function POST(req: NextRequest) {
  const s = await requireSession(req);
  if (s instanceof NextResponse) return s;
  const body = (await req.json().catch(() => null)) as { hostname?: string; brandName?: string; seedUrls?: string[] } | null;

  let hostname: string;
  try {
    const raw = body?.hostname?.trim() ?? "";
    hostname = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return jsonError("Enter a domain such as www.example.com");
  }
  if (!hostname.includes(".") || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(hostname)) return jsonError("Enter a public domain such as www.example.com");

  const seedUrls = (body?.seedUrls ?? [])
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 10)
    .filter((u) => {
      try {
        return /^https?:$/.test(new URL(u).protocol);
      } catch {
        return false;
      }
    });

  hostname = await canonicalHost(hostname);
  const brandName = body?.brandName?.trim() || hostname.replace(/^www\./, "").split(".")[0];
  const ids = await createRun({ hostname, brandName, seedUrls, createdBy: s.email });
  return NextResponse.json(ids);
}
