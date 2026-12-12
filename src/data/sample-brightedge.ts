/**
 * SAMPLE DATA — hand-built, not produced by the crawler.
 *
 * Used to drive the UI before the live pipeline exists, and as the labelled
 * fallback if a live crawl fails during a demo.
 *
 * Provenance:
 *  - On-site claims: the three seeded observations in the exercise brief, plus
 *    BrightEdge pages found via web search (Dec 2026). Excerpts are taken from
 *    search snippets / the brief and have NOT been verified against fetched page
 *    text, so excerptVerified = false throughout.
 *  - Off-site and third-party sources: illustrative placeholders (fetchStatus =
 *    "mocked"). Those tabs are placeholders in the prototype.
 */
import type { Claim, CrawlRun, Domain, RunBundle, Source } from "@/lib/model/types";
import { analyze } from "@/lib/pipeline/analyze";

const RUN = "run_sample_brightedge";
const OBSERVED = "2026-12-11T10:00:00.000Z";

const domain: Domain = {
  id: "dom_sample_brightedge",
  hostname: "www.brightedge.com",
  brandName: "BrightEdge",
  relationship: "own",
  createdBy: "system",
  createdAt: OBSERVED,
  latestRunId: RUN,
};

const src = (
  id: string,
  url: string,
  title: string,
  tier: Source["tier"],
  subtype: Source["subtype"],
  fetchStatus: Source["fetchStatus"],
  statusReason: string | null = null,
  statedDate: string | null = null,
): Source => ({
  id,
  runId: RUN,
  url,
  title,
  tier,
  subtype,
  fetchStatus,
  statusReason,
  observedAt: fetchStatus === "skipped" ? null : OBSERVED,
  statedDate,
  claimCount: 0,
});

const sources: Source[] = [
  // --- T1 owned web: included
  src("s_about", "https://www.brightedge.com/about", "About BrightEdge", "T1_owned_web", "company_page", "fetched"),
  src("s_jimyu", "https://www.brightedge.com/about/leadership/jim-yu", "Leadership — Jim Yu", "T1_owned_web", "leadership_bio", "fetched"),
  src("s_founder", "https://www.brightedge.com/about/founder-stories", "Founder Stories", "T1_owned_web", "company_page", "fetched"),
  src("s_asset_jimyu", "https://www.brightedge.com/asset/jim-yu", "BrightEdge Leadership Team (asset page)", "T1_owned_web", "leadership_bio", "fetched"),
  src("s_lemuel", "https://www.brightedge.com/about/leadership/lemuel-park", "Leadership — Lemuel Park", "T1_owned_web", "leadership_bio", "fetched"),
  src("s_blog_genai", "https://help.brightedge.com/blog/pioneering-generative-ai-future", "Blog — Pioneering the Generative AI future", "T1_owned_web", "blog_post", "fetched"),
  src("s_home", "https://www.brightedge.com/", "BrightEdge — Home", "T1_owned_web", "company_page", "fetched"),
  src("s_catalyst", "https://www.brightedge.com/ai-catalyst", "AI Catalyst", "T1_owned_web", "product_page", "fetched"),
  // --- T1 owned web: skipped / failed (shows what the crawl excluded and why)
  src("s_careers", "https://www.brightedge.com/careers/customer-team", "Careers — Customer team", "T1_owned_web", "other_page", "skipped", "Out of scope: /careers pages carry no brand facts"),
  src("s_login", "https://www.brightedge.com/user/login", "Login", "T1_owned_web", "other_page", "skipped", "Disallowed by robots.txt"),
  src("s_blog_cap", "https://www.brightedge.com/blog/ai-overviews-one-year", "Blog — AI Overviews at the one-year mark", "T1_owned_web", "blog_post", "skipped", "Page cap reached (blog sample limit)"),
  src("s_404", "https://www.brightedge.com/resources/legacy-datasheet", "Legacy datasheet", "T1_owned_web", "resource_page", "failed", "HTTP 404"),
  // --- T2 official off-site (placeholder)
  src("s_linkedin", "https://www.linkedin.com/company/brightedge", "LinkedIn company page", "T2_official_offsite", "brand_profile", "mocked", "Requires login — values entered manually for illustration"),
  src("s_latka", "https://getlatka.com/companies/brightedge/interviews/brightedge-jim-yu-2024", "CEO interview (Latka, Sep 2024)", "T2_official_offsite", "exec_interview", "mocked", "Placeholder — not fetched", "2024-09-05"),
  // --- T3 third-party (placeholder)
  src("s_yespress", "https://yespress.io/jim-yu", "Founder profile (yespress)", "T3_third_party", "third_party_blog", "mocked", "Placeholder — not fetched"),
];

let n = 0;
const claim = (p: Partial<Claim> & Pick<Claim, "sourceId" | "metricKey" | "valueRaw" | "claimText" | "excerpt">): Claim => ({
  id: `c${++n}`,
  runId: RUN,
  subject: "BrightEdge",
  valueNum: null,
  valueText: null,
  qualifier: "exact",
  scopeTerms: [],
  excerptVerified: false,
  sectionHeading: null,
  claimType: "fact",
  asOf: null,
  asOfBasis: "unknown",
  temporalState: "current",
  extractionConfidence: 0.85,
  ...p,
});

const claims: Claim[] = [
  // About page (brief observation 1)
  claim({
    sourceId: "s_about",
    metricKey: "customers_total",
    valueRaw: "2,400",
    valueNum: 2400,
    scopeTerms: ["global"],
    claimText: "BrightEdge has 2,400 global customers.",
    excerpt: "2,400 global customers",
  }),
  claim({
    sourceId: "s_about",
    metricKey: "fortune100_customers",
    valueRaw: "57",
    valueNum: 57,
    claimText: "57 of the Fortune 100 are BrightEdge customers.",
    excerpt: "57 of the Fortune 100",
  }),

  // CEO bio (brief observation 2)
  claim({
    sourceId: "s_jimyu",
    metricKey: "users_professionals",
    valueRaw: "over 20,000",
    valueNum: 20000,
    qualifier: "over",
    scopeTerms: ["digital marketing professionals"],
    claimText: "BrightEdge is used by over 20,000 digital marketing professionals.",
    excerpt: "used by over 20,000 digital marketing professionals across 8,400 brands",
  }),
  claim({
    sourceId: "s_jimyu",
    metricKey: "brands_served",
    valueRaw: "8,400",
    valueNum: 8400,
    claimText: "BrightEdge is used across 8,400 brands.",
    excerpt: "used by over 20,000 digital marketing professionals across 8,400 brands",
  }),
  claim({
    sourceId: "s_jimyu",
    metricKey: "founder_title",
    subject: "Jim Yu",
    valueRaw: "Chief Executive Officer and Founder",
    valueText: "Chief Executive Officer and Founder",
    claimText: "Jim Yu is BrightEdge's Chief Executive Officer and Founder.",
    excerpt: "Jim Yu — Chief Executive Officer and Founder",
    extractionConfidence: 0.95,
  }),
  claim({
    sourceId: "s_jimyu",
    metricKey: "ceo",
    valueRaw: "Jim Yu",
    valueText: "Jim Yu",
    claimText: "Jim Yu is the CEO of BrightEdge.",
    excerpt: "Jim Yu is the CEO and co-founder of BrightEdge",
    extractionConfidence: 0.95,
  }),

  // Founder Stories (brief observation 3) — mixes milestones with a "Today" section
  claim({
    sourceId: "s_founder",
    metricKey: "employee_count",
    valueRaw: "over 300",
    valueNum: 300,
    qualifier: "over",
    sectionHeading: "BrightEdge Today",
    temporalState: "possibly_stale",
    claimText: "BrightEdge has over 300 employees.",
    excerpt: "over 300 employees",
  }),
  claim({
    sourceId: "s_founder",
    metricKey: "brands_served",
    valueRaw: "8,500",
    valueNum: 8500,
    sectionHeading: "BrightEdge Today",
    claimText: "BrightEdge serves 8,500 brands.",
    excerpt: "8,500 brands",
  }),
  claim({
    sourceId: "s_founder",
    metricKey: "customers_direct",
    valueRaw: "1,000",
    valueNum: 1000,
    scopeTerms: ["direct"],
    sectionHeading: "BrightEdge Today",
    claimText: "BrightEdge has 1,000 direct customers.",
    excerpt: "1,000 direct customers",
  }),
  claim({
    sourceId: "s_founder",
    metricKey: "office_count",
    valueRaw: "four",
    valueNum: 4,
    temporalState: "possibly_stale",
    claimText: "BrightEdge has four offices worldwide.",
    excerpt: "300 employees across four offices worldwide",
    extractionConfidence: 0.8,
  }),
  claim({
    sourceId: "s_founder",
    metricKey: "founded_year",
    valueRaw: "2007",
    valueNum: 2007,
    valueText: "2007",
    temporalState: "historical",
    asOf: "2007",
    asOfBasis: "stated",
    claimText: "Jim Yu founded BrightEdge in 2007 with co-founder and CTO Lemuel Park.",
    excerpt: "In 2007, Jim founded BrightEdge with co-founder and CTO Lemuel Park.",
    extractionConfidence: 0.95,
  }),

  // Leadership asset page — contradicts the CEO bio on Jim Yu's current title
  claim({
    sourceId: "s_asset_jimyu",
    metricKey: "founder_title",
    subject: "Jim Yu",
    valueRaw: "Founder and Executive Chairman",
    valueText: "Founder and Executive Chairman",
    claimText: "Jim Yu is the founder and Executive Chairman of BrightEdge.",
    excerpt: "Jim is the founder and Executive Chairman of BrightEdge",
    extractionConfidence: 0.9,
  }),
  // Blog post signed "Founder and Executive Chairman"
  claim({
    sourceId: "s_blog_genai",
    metricKey: "founder_title",
    subject: "Jim Yu",
    valueRaw: "Founder and Executive Chairman",
    valueText: "Founder and Executive Chairman",
    claimText: "Jim Yu signs as Founder and Executive Chairman.",
    excerpt: "Jim Yu, Founder and Executive Chairman, BrightEdge",
    extractionConfidence: 0.85,
  }),
  // Opinion — linked, never compared
  claim({
    sourceId: "s_home",
    metricKey: "positioning",
    valueRaw: "leading enterprise SEO and content platform",
    valueText: "leading enterprise SEO and content platform",
    claimType: "opinion",
    claimText: "BrightEdge describes itself as the leading enterprise SEO and content platform.",
    excerpt: "the leading enterprise SEO and content platform",
    extractionConfidence: 0.7,
  }),

  // Lemuel Park bio
  claim({
    sourceId: "s_lemuel",
    metricKey: "cto",
    valueRaw: "Lemuel Park",
    valueText: "Lemuel Park",
    claimText: "Lemuel Park is BrightEdge's CTO and co-founder.",
    excerpt: "Lemuel Park is the CTO and co-founder of BrightEdge",
    extractionConfidence: 0.95,
  }),
  claim({
    sourceId: "s_lemuel",
    metricKey: "founded_year",
    valueRaw: "2007",
    valueNum: 2007,
    valueText: "2007",
    temporalState: "historical",
    asOf: "2007",
    asOfBasis: "stated",
    claimText: "BrightEdge was founded in 2007.",
    excerpt: "since the company's founding in 2007",
    extractionConfidence: 0.9,
  }),

  // --- Placeholders: official off-site
  claim({
    sourceId: "s_linkedin",
    metricKey: "employee_count",
    valueRaw: "501–1,000",
    valueNum: 750,
    qualifier: "approx",
    asOf: "2026-12",
    asOfBasis: "inferred",
    claimText: "Company size: 501–1,000 employees.",
    excerpt: "Company size 501-1,000 employees",
  }),
  claim({
    sourceId: "s_linkedin",
    metricKey: "headquarters",
    valueRaw: "Foster City, CA",
    valueText: "Foster City, CA",
    claimText: "Headquarters: Foster City, CA.",
    excerpt: "Headquarters Foster City, CA",
  }),
  claim({
    sourceId: "s_latka",
    metricKey: "employee_count",
    valueRaw: "500",
    valueNum: 500,
    asOf: "2024-09-05",
    asOfBasis: "stated",
    claimText: "Team size of 500 employees (founder interview, Sep 2024).",
    excerpt: "Team Size | 500 employees",
  }),
  // --- Placeholders: third-party
  claim({
    sourceId: "s_yespress",
    metricKey: "brands_served",
    valueRaw: "8,400",
    valueNum: 8400,
    claimText: "20,000+ marketers across 8,400 brands.",
    excerpt: "20,000+ marketers across 8,400 brands",
  }),
  claim({
    sourceId: "s_yespress",
    metricKey: "founder_title",
    subject: "Jim Yu",
    valueRaw: "Founder & CEO",
    valueText: "Founder & CEO",
    claimText: "Jim Yu — Founder & CEO, BrightEdge.",
    excerpt: "Jim Yu - Founder & CEO, BrightEdge",
  }),
];

for (const s of sources) s.claimCount = claims.filter((c) => c.sourceId === s.id).length;

const included = sources.filter((s) => s.tier === "T1_owned_web" && s.fetchStatus === "fetched").length;

const run: CrawlRun = {
  id: RUN,
  domainId: domain.id,
  status: "complete",
  dataMode: "sample",
  startedAt: OBSERVED,
  finishedAt: OBSERVED,
  pageLimit: 50,
  pagesDiscovered: sources.filter((s) => s.tier === "T1_owned_web").length,
  pagesIncluded: included,
  pagesSkipped: sources.filter((s) => s.fetchStatus === "skipped").length,
  pagesFailed: sources.filter((s) => s.fetchStatus === "failed").length,
  pagesProcessed: included,
  claimsExtracted: claims.length,
  claimsRejected: 0,
  error: null,
  createdBy: "system",
};

const { issues, facts, decisions } = analyze({ runId: RUN, subject: "BrightEdge", sources, claims, now: OBSERVED });

export const SAMPLE_BUNDLE: RunBundle = { domain, run, sources, claims, issues, facts, tasks: [], decisions };

/**
 * Labelled off-site placeholders (T2 / T3) for a live BrightEdge run. Off-site
 * sources are not crawled in the prototype; these mocked items show how they
 * are compared against the website value. Fresh ids per run.
 */
export function offsitePlaceholders(runId: string): { sources: Source[]; claims: Claim[] } {
  const offSources = sources.filter((s) => s.tier !== "T1_owned_web");
  const idMap = new Map(offSources.map((s) => [s.id, crypto.randomUUID()]));
  return {
    sources: offSources.map((s) => ({ ...s, id: idMap.get(s.id)!, runId })),
    claims: claims
      .filter((c) => idMap.has(c.sourceId))
      .map((c) => ({ ...c, id: crypto.randomUUID(), runId, sourceId: idMap.get(c.sourceId)! })),
  };
}
