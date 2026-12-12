/**
 * Discovery: robots.txt -> sitemap(s) -> candidate URLs -> include / skip with a reason.
 */
import * as cheerio from "cheerio";
import type { SourceSubtype } from "@/lib/model/types";
import { parseRobots, type Robots } from "./robots";
import { politeFetch, REQUEST_GAP_MS, sleep } from "./http";

export interface Candidate {
  url: string;
  lastmod: string | null;
  subtype: SourceSubtype;
  include: boolean;
  reason: string | null; // why skipped
  priority: number; // lower = more important
}

export interface DiscoveryResult {
  robotsFound: boolean;
  sitemapsRead: string[];
  candidates: Candidate[];
  notes: string[];
}

const MAX_CHILD_SITEMAPS = 12;
const MAX_URLS_READ = 5000;
export const BLOG_SAMPLE = 8;
const MAX_HUB_PAGES = 4;

/** Fetch robots + sitemaps. Throws with a plain message if nothing usable is found. */
export async function discover(hostname: string, pageLimit: number): Promise<DiscoveryResult> {
  const origin = `https://${hostname}`;
  const notes: string[] = [];

  const robotsRes = await politeFetch(`${origin}/robots.txt`, "text/plain,*/*");
  let robots: Robots;
  const robotsFound = robotsRes.ok && !/html/i.test(robotsRes.contentType);
  if (robotsFound) {
    robots = parseRobots(robotsRes.body);
  } else {
    robots = parseRobots("");
    notes.push(robotsRes.status === 0 ? `robots.txt unreachable (${robotsRes.error})` : `No robots.txt (HTTP ${robotsRes.status}); crawling with default rules`);
    if (robotsRes.status === 0) throw new Error(`Could not reach ${hostname}: ${robotsRes.error}`);
  }

  const queue = robots.sitemaps.length ? [...robots.sitemaps] : [`${origin}/sitemap.xml`];
  const seenSitemaps = new Set<string>();
  const urls = new Map<string, string | null>();
  const sitemapsRead: string[] = [];

  while (queue.length && seenSitemaps.size < MAX_CHILD_SITEMAPS && urls.size < MAX_URLS_READ) {
    const sm = queue.shift()!;
    if (seenSitemaps.has(sm)) continue;
    seenSitemaps.add(sm);
    await sleep(REQUEST_GAP_MS);
    const res = await politeFetch(sm, "application/xml,text/xml,*/*");
    if (!res.ok) {
      notes.push(`Sitemap ${sm} returned ${res.status || res.error}`);
      continue;
    }
    sitemapsRead.push(sm);
    const $ = cheerio.load(res.body, { xml: true });
    const children = $("sitemapindex > sitemap > loc")
      .map((_, el) => $(el).text().trim())
      .get();
    // Prefer page/company sitemaps over product feeds or image sitemaps
    children.sort((a, b) => sitemapRank(a) - sitemapRank(b));
    queue.push(...children);
    $("urlset > url").each((_, el) => {
      const loc = $(el).find("loc").first().text().trim();
      const lastmod = $(el).find("lastmod").first().text().trim() || null;
      if (loc && !urls.has(loc)) urls.set(loc, lastmod);
    });
  }

  if (!urls.size) {
    // No sitemap: fall back to the homepage only, so the run still shows something honest
    notes.push("No sitemap URLs found; falling back to links on the homepage");
    await sleep(REQUEST_GAP_MS);
    const home = await politeFetch(`${origin}/`);
    if (!home.ok) throw new Error(`No sitemap and the homepage returned ${home.status || home.error}`);
    urls.set(`${origin}/`, null);
    const $ = cheerio.load(home.body);
    $("a[href]").each((_, a) => {
      try {
        const u = new URL($(a).attr("href")!, origin);
        if (u.hostname.replace(/^www\./, "") === hostname.replace(/^www\./, "")) urls.set(u.origin + u.pathname, null);
      } catch {}
    });
  }

  // Many sites leave bios and sub-pages out of the sitemap: follow links one hop from hub pages
  const firstPass = selectUrls([...urls], hostname, robots, pageLimit);
  const hubs = firstPass
    .filter((c) => c.include && (c.priority === 0 || (c.priority === 1 && depth(c.url) <= 2)))
    .sort((a, b) => Number(b.subtype === "leadership_bio") - Number(a.subtype === "leadership_bio") || depth(a.url) - depth(b.url))
    .slice(0, MAX_HUB_PAGES);
  let added = 0;
  for (const hub of hubs) {
    await sleep(REQUEST_GAP_MS);
    const res = await politeFetch(hub.url);
    if (!res.ok) continue;
    const $ = cheerio.load(res.body);
    $("a[href]").each((_, a) => {
      try {
        const u = new URL($(a).attr("href")!, hub.url);
        u.hash = "";
        u.search = "";
        if (!/^https?:$/.test(u.protocol)) return;
        const key = u.toString();
        if (!urls.has(key) && !urls.has(key.replace(/\/$/, "")) && !urls.has(key + "/")) {
          urls.set(key, null);
          added++;
        }
      } catch {}
    });
  }
  if (added) notes.push(`Found ${added} extra URLs by following links from ${hubs.length} hub pages`);

  return { robotsFound, sitemapsRead, candidates: selectUrls([...urls], hostname, robots, pageLimit), notes };
}

function sitemapRank(url: string): number {
  const u = url.toLowerCase();
  if (/page|company|about|static|main/.test(u)) return 0;
  if (/post|blog|news|press/.test(u)) return 1;
  if (/image|video|product|tag|category|author/.test(u)) return 3;
  return 2;
}

// ---------------------------------------------------------------------------

const EXCLUDE: [RegExp, string][] = [
  [/\/(login|signin|sign-in|signup|register|account|user|cart|checkout)(\/|$)/i, "Account or login page"],
  [/\/(careers?|jobs?)(\/|$)/i, "Out of scope: careers pages carry no brand facts"],
  [/\/(privacy|terms|legal|cookies?|gdpr|accessibility|sitemap)(-[a-z-]+)?(\/|$)/i, "Out of scope: legal / policy page"],
  [/\/(tag|tags|category|categories|author|page\/\d+|search)(\/|$)/i, "Out of scope: listing or archive page"],
  [/\.(pdf|jpe?g|png|gif|svg|webp|zip|mp4|mp3|xml|json)$/i, "Out of scope: not an HTML page"],
  [/\/(fr|de|es|it|ja|jp|zh|ko|pt|nl|sv|ru)(-[a-z]{2})?(\/|$)/i, "Out of scope: non-English locale"],
  [/\/(thank-you|thanks|confirmation|unsubscribe)(\/|$)/i, "Out of scope: utility page"],
];

const COMPANY = new Set(["about", "about-us", "company", "who-we-are", "our-story", "mission", "history", "investors", "contact", "contact-us"]);
const LEADERSHIP = new Set(["leadership", "team", "management", "executives", "board", "people", "founders"]);
const PRESS_NAMES = new Set(["press", "news", "newsroom", "media", "press-releases", "in-the-news", "press-room"]);
/** Press sections go by many names: news-and-press, press-center, media-room, … */
const PRESS = { has: (seg: string) => PRESS_NAMES.has(seg) || /(^|-)(press|news|newsroom)(-|$)/.test(seg) };
const CUSTOMER = new Set(["customers", "customer-stories", "case-studies", "awards", "partners"]);
const PRODUCT = new Set([
  "platform", "product", "products", "solution", "solutions", "features", "capabilities", "pricing", "plans", "editions",
  "integrations", "integration", "connectors", "apps", "marketplace", "use-cases", "use-case", "industries", "industry", "technology", "compare",
]);
const RESOURCE = new Set(["resources", "research", "reports"]);
const BLOG = new Set(["blog", "insights", "articles", "posts", "stories"]);
const EDUCATIONAL = new Set(["glossary", "learn", "academy", "university", "webinars", "events", "podcast", "podcasts", "videos"]);

export const PRESS_SAMPLE = 10;

type Classified = { subtype: SourceSubtype; priority: number; sample?: "blog" | "press" } | { reason: string };

/** Classify by path segments, so a blog slug containing "about" is still a blog post. */
function classify(path: string): Classified {
  const segs = path.toLowerCase().split("/").filter(Boolean);
  if (!segs.length) return { subtype: "company_page", priority: 0 };
  const [s0] = segs;
  const isPressItem = segs.length >= 2 && segs.some((s) => PRESS.has(s)) && !PRESS.has(segs.at(-1)!);

  if (COMPANY.has(s0)) {
    if (isPressItem) return { subtype: "press_page", priority: 3, sample: "press" };
    if (segs.some((s) => LEADERSHIP.has(s))) return { subtype: "leadership_bio", priority: 1 };
    return { subtype: "company_page", priority: 1 };
  }
  if (LEADERSHIP.has(s0)) return { subtype: "leadership_bio", priority: 1 };
  if (PRESS.has(s0)) return isPressItem ? { subtype: "press_page", priority: 3, sample: "press" } : { subtype: "press_page", priority: 2 };
  if (CUSTOMER.has(s0)) return { subtype: "company_page", priority: segs.length === 1 ? 2 : 4 };
  // Short "ai-*" slugs are product names (ai-catalyst); long ones are articles
  if (PRODUCT.has(s0) || /^ai-[a-z0-9]+(-[a-z0-9]+)?$/.test(s0))
    return { subtype: "product_page", priority: segs.length === 1 ? 2 : 4 };
  if (RESOURCE.has(s0)) return segs.length === 1 ? { subtype: "resource_page", priority: 4 } : { reason: "Out of scope: individual resource / download page" };
  if (BLOG.has(s0)) return segs.length === 1 ? { reason: "Out of scope: blog index page" } : { subtype: "blog_post", priority: 3, sample: "blog" };
  if (EDUCATIONAL.has(s0)) return { reason: "Out of scope: glossary / educational content" };
  return { reason: "Out of scope: no company, leadership, press or product pattern" };
}

export function selectUrls(
  urls: [string, string | null][],
  hostname: string,
  robots: Robots,
  pageLimit: number,
): Candidate[] {
  const bare = hostname.replace(/^www\./, "");
  const seen = new Set<string>();
  const out: (Candidate & { sample?: "blog" | "press" })[] = [];

  for (const [raw, lastmod] of urls) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      continue;
    }
    u.hash = "";
    const key = (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "")).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const url = u.toString();
    const path = u.pathname;
    const base = { url, lastmod, include: false, priority: 9 };

    // Same brand domain only (subdomains like help.example.com count as owned web)
    if (u.hostname !== hostname && !u.hostname.endsWith(`.${bare}`) && u.hostname !== bare) {
      out.push({ ...base, subtype: "other_page", reason: "Out of scope: different domain" });
      continue;
    }
    if (!robots.isAllowed(url)) {
      out.push({ ...base, subtype: "other_page", reason: "Disallowed by robots.txt" });
      continue;
    }
    if (u.search) {
      out.push({ ...base, subtype: "other_page", reason: "Out of scope: URL with query string" });
      continue;
    }
    const ex = EXCLUDE.find(([re]) => re.test(path));
    if (ex) {
      out.push({ ...base, subtype: "other_page", reason: ex[1] });
      continue;
    }
    const c = classify(path);
    if ("reason" in c) out.push({ ...base, subtype: "other_page", reason: c.reason });
    else out.push({ ...base, subtype: c.subtype, include: true, reason: null, priority: c.priority, sample: c.sample });
  }

  // Point-in-time content: keep only the most recent sample of blog posts and press items
  for (const [kind, limit, label] of [
    ["blog", BLOG_SAMPLE, "Blog sample limit"],
    ["press", PRESS_SAMPLE, "Press sample limit"],
  ] as const) {
    out
      .filter((c) => c.include && c.sample === kind)
      .sort((a, b) => (b.lastmod ?? "").localeCompare(a.lastmod ?? ""))
      .slice(limit)
      .forEach((c) => {
        c.include = false;
        c.reason = `${label} (${limit} most recent)`;
      });
  }

  // Global cap, by priority then shallowest path
  const included = out
    .filter((c) => c.include)
    .sort((a, b) => a.priority - b.priority || depth(a.url) - depth(b.url) || a.url.localeCompare(b.url));
  included.slice(pageLimit).forEach((c) => {
    c.include = false;
    c.reason = `Page cap reached (${pageLimit} pages)`;
  });

  return out
    .map(({ sample: _s, ...c }) => c)
    .sort((a, b) => Number(b.include) - Number(a.include) || a.priority - b.priority || a.url.localeCompare(b.url));
}

function depth(url: string): number {
  try {
    return new URL(url).pathname.split("/").filter(Boolean).length;
  } catch {
    return 99;
  }
}
