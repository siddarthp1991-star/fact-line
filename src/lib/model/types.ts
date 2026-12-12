/**
 * Factline data contract.
 *
 * Principles
 *  - A Claim is an immutable record of what a source said (verbatim excerpt + where + when).
 *  - All judgement lives elsewhere: Issues (what the system suspects) and Decisions (what a human decided).
 *  - A Fact is the reviewed result for one metric; it becomes canonical only after approval.
 */

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

/** Who said it. T1 is the only tier crawled live in the prototype. */
export type SourceTier = "T1_owned_web" | "T2_official_offsite" | "T3_third_party";

export type SourceSubtype =
  // T1
  | "company_page"
  | "leadership_bio"
  | "product_page"
  | "blog_post"
  | "press_page"
  | "resource_page"
  | "other_page"
  // T2 (placeholder in prototype)
  | "brand_profile" // LinkedIn About, YouTube channel, G2 vendor profile
  | "press_release"
  | "regulatory_filing"
  | "exec_interview"
  // T3 (placeholder in prototype)
  | "news"
  | "analyst"
  | "review"
  | "community" // Reddit, Quora
  | "third_party_blog"
  | "competitor_site";

export type FetchStatus = "pending" | "fetched" | "skipped" | "failed" | "mocked";

export interface Source {
  id: string;
  runId: string;
  url: string;
  title: string | null;
  tier: SourceTier;
  subtype: SourceSubtype;
  fetchStatus: FetchStatus;
  /** Why skipped / failed, e.g. "out of scope: /careers", "HTTP 404", "robots.txt disallow" */
  statusReason: string | null;
  observedAt: string | null; // ISO, when we fetched it
  statedDate: string | null; // ISO date if the page shows one (published / updated)
  claimCount: number;
}

// ---------------------------------------------------------------------------
// Metrics (what is being counted)
// ---------------------------------------------------------------------------

export type MetricFamily = "customer_base" | "company_profile" | "leadership" | "product" | "recognition";

export interface MetricDefinition {
  key: string;
  family: MetricFamily;
  label: string;
  /** Plain-language definition shown to the reviewer */
  definition: string;
  unit: "count" | "year" | "text" | "percent";
  /** Shown on the Brand Fact Sheet even when no claim was found */
  keyFact: boolean;
  /**
   * How claims for this metric are compared:
   * single (default) — one value for the brand; per_subject — one value per named subject
   * (a founder's title, an integration's status); list — many values can all be true (awards), never compared.
   */
  compare?: "single" | "per_subject" | "list";
  /** For per_subject metrics: what the subjects are called ("founders", "integrations") */
  pluralLabel?: string;
}

// ---------------------------------------------------------------------------
// Claims (immutable extraction records)
// ---------------------------------------------------------------------------

export type ClaimType = "fact" | "opinion";
export type ValueQualifier = "exact" | "over" | "approx" | "under";
export type AsOfBasis = "stated" | "inferred" | "unknown";
export type TemporalState = "current" | "historical" | "possibly_stale";

export interface Claim {
  id: string;
  runId: string;
  sourceId: string;
  subject: string; // e.g. "BrightEdge"
  metricKey: string; // -> MetricDefinition.key
  valueRaw: string; // "over 20,000"
  valueNum: number | null; // 20000
  valueText: string | null; // for text metrics, e.g. HQ city
  qualifier: ValueQualifier;
  /** Words that change meaning: "direct", "global", "digital marketing professionals" */
  scopeTerms: string[];
  claimText: string; // normalised one-line statement
  excerpt: string; // verbatim text from the page
  /** True when the excerpt was found verbatim in the fetched page text */
  excerptVerified: boolean;
  sectionHeading: string | null; // e.g. "BrightEdge Today"
  claimType: ClaimType;
  asOf: string | null;
  asOfBasis: AsOfBasis;
  temporalState: TemporalState;
  extractionConfidence: number; // 0..1
}

// ---------------------------------------------------------------------------
// Issues (what the system suspects — only created when the user must act)
// ---------------------------------------------------------------------------

export type IssueSection = "on_site" | "official_offsite" | "third_party";

export type IssueType =
  | "value_conflict" // same metric, same scope, overlapping time, different values
  | "scope_difference" // same family, different scope terms — needs a definition
  | "time_difference" // same metric, different as-of — older one may need updating
  | "possibly_stale" // presented as current but sits in a dated / historical context
  | "unresolved"; // date or scope unknown — the system cannot classify it

export type IssueStatus =
  | "open"
  | "pending_approval" // resolution proposed, awaiting Brand Manager (status label only)
  | "approved"
  | "dismissed";

/** Human verdict vocabulary from the brief */
export type Verdict = "duplicate" | "compatible" | "conflicting" | "stale" | "unresolved";

export type Severity = "high" | "medium" | "low";

export interface Issue {
  id: string;
  runId: string;
  section: IssueSection;
  type: IssueType;
  severity: Severity;
  metricKey: string;
  metricFamily: MetricFamily;
  title: string; // "Two different customer counts"
  /** System reasoning, plain language. Describes the difference; never recommends a value. */
  reason: string;
  claimIds: string[];
  status: IssueStatus;
  resolution: IssueResolution | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueResolution {
  verdict: Verdict;
  /** Canonical value chosen by the user (for count metrics) */
  canonicalValueNum: number | null;
  canonicalValueText: string | null;
  canonicalQualifier: ValueQualifier;
  /** Definition the user wrote, e.g. "Customers = all paying accounts incl. agency-managed" */
  definition: string | null;
  asOf: string | null;
  note: string | null;
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

// ---------------------------------------------------------------------------
// Facts (Brand Fact Sheet entries)
// ---------------------------------------------------------------------------

export type FactStatus =
  | "canonical" // approved
  | "proposed" // awaiting Brand Manager
  | "single_source" // one claim, nothing contradicts it, not yet confirmed
  | "disputed" // open issue(s) exist
  | "not_found"; // key fact with no claim on the crawled pages

export interface Fact {
  id: string;
  runId: string;
  metricKey: string;
  status: FactStatus;
  valueNum: number | null;
  valueText: string | null;
  qualifier: ValueQualifier;
  /** For disputed facts: the distinct values seen */
  competingValues: { valueRaw: string; claimIds: string[] }[];
  definition: string | null;
  asOf: string | null;
  supportingClaimIds: string[];
  supersededClaimIds: string[];
  openIssueIds: string[];
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Update tasks ("where to update" after approval)
// ---------------------------------------------------------------------------

export type UpdateSurface = "website" | "brand_profile" | "third_party";
export type UpdateTaskStatus = "todo" | "done" | "verified";
export type UpdateAction = "update_value" | "add_definition" | "mark_historical" | "request_correction";

export interface UpdateTask {
  id: string;
  runId: string;
  factId: string;
  issueId: string;
  surface: UpdateSurface;
  owner: "Content team" | "Marketing / social" | "PR / outreach";
  sourceId: string;
  url: string;
  currentExcerpt: string;
  action: UpdateAction;
  instruction: string; // "Change '8,400 brands' to '8,500 brands'"
  status: UpdateTaskStatus;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

export type DecisionAction =
  | "issue_flagged" // system
  | "resolution_proposed"
  | "resolution_edited"
  | "resolution_approved"
  | "issue_dismissed"
  | "issue_reopened"
  | "task_status_changed";

export interface Decision {
  id: string;
  runId: string;
  issueId: string | null;
  actor: string; // user email or "system"
  actorKind: "system" | "user";
  action: DecisionAction;
  summary: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Domains and runs
// ---------------------------------------------------------------------------

export type RunStatus = "queued" | "discovering" | "crawling" | "extracting" | "analyzing" | "complete" | "failed";

export interface Domain {
  id: string;
  hostname: string; // "www.brightedge.com"
  brandName: string; // "BrightEdge"
  relationship: "own" | "competitor"; // only "own" used in the prototype
  createdBy: string;
  createdAt: string;
  latestRunId: string | null;
}

export interface CrawlRun {
  id: string;
  domainId: string;
  status: RunStatus;
  /** "live" = crawled now; "snapshot" = recorded run replayed; "sample" = hand-made demo data */
  dataMode: "live" | "snapshot" | "sample";
  startedAt: string;
  finishedAt: string | null;
  pageLimit: number;
  pagesDiscovered: number;
  pagesIncluded: number;
  pagesSkipped: number;
  pagesFailed: number;
  pagesProcessed: number;
  claimsExtracted: number;
  claimsRejected: number; // excerpt could not be verified
  error: string | null;
  createdBy: string;
  /** Extra URLs the user asked to crawl (pages missing from the sitemap) */
  seedUrls?: string[];
  /** Plain-language log of what discovery found or skipped in bulk */
  notes?: string[];
}

/** Everything the UI needs for one run */
export interface RunBundle {
  domain: Domain;
  run: CrawlRun;
  sources: Source[];
  claims: Claim[];
  issues: Issue[];
  facts: Fact[];
  tasks: UpdateTask[];
  decisions: Decision[];
}
