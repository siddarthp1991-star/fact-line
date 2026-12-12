import {
  doublePrecision,
  pgTable,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull().default("reviewer"), // admin | reviewer
  passwordHash: text("password_hash").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const domains = pgTable(
  "domains",
  {
    id: id(),
    hostname: text("hostname").notNull(),
    brandName: text("brand_name").notNull(),
    relationship: text("relationship").notNull().default("own"),
    createdBy: text("created_by").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    latestRunId: text("latest_run_id"),
  },
  (t) => [uniqueIndex("domains_hostname_idx").on(t.hostname)],
);

export const crawlRuns = pgTable(
  "crawl_runs",
  {
    id: id(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"),
    dataMode: text("data_mode").notNull().default("live"),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    pageLimit: integer("page_limit").notNull().default(50),
    pagesDiscovered: integer("pages_discovered").notNull().default(0),
    pagesIncluded: integer("pages_included").notNull().default(0),
    pagesSkipped: integer("pages_skipped").notNull().default(0),
    pagesFailed: integer("pages_failed").notNull().default(0),
    pagesProcessed: integer("pages_processed").notNull().default(0),
    claimsExtracted: integer("claims_extracted").notNull().default(0),
    claimsRejected: integer("claims_rejected").notNull().default(0),
    error: text("error"),
    createdBy: text("created_by").notNull(),
    seedUrls: jsonb("seed_urls").$type<string[]>().notNull().default([]),
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    /** Crawl worker lease, so two polls never process the same batch */
    leaseUntil: ts("lease_until"),
  },
  (t) => [index("runs_domain_idx").on(t.domainId)],
);

export const sources = pgTable(
  "sources",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title"),
    tier: text("tier").notNull(),
    subtype: text("subtype").notNull(),
    fetchStatus: text("fetch_status").notNull(), // fetched | skipped | failed | mocked | pending
    statusReason: text("status_reason"),
    observedAt: ts("observed_at"),
    statedDate: text("stated_date"),
    claimCount: integer("claim_count").notNull().default(0),
    /** Extracted main text, kept so excerpts can always be re-verified */
    pageText: text("page_text"),
  },
  (t) => [index("sources_run_idx").on(t.runId)],
);

export const claims = pgTable(
  "claims",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    metricKey: text("metric_key").notNull(),
    valueRaw: text("value_raw").notNull(),
    valueNum: doublePrecision("value_num"),
    valueText: text("value_text"),
    qualifier: text("qualifier").notNull().default("exact"),
    scopeTerms: jsonb("scope_terms").$type<string[]>().notNull().default([]),
    claimText: text("claim_text").notNull(),
    excerpt: text("excerpt").notNull(),
    excerptVerified: boolean("excerpt_verified").notNull().default(false),
    sectionHeading: text("section_heading"),
    claimType: text("claim_type").notNull().default("fact"),
    asOf: text("as_of"),
    asOfBasis: text("as_of_basis").notNull().default("unknown"),
    temporalState: text("temporal_state").notNull().default("current"),
    extractionConfidence: real("extraction_confidence").notNull().default(0.5),
  },
  (t) => [index("claims_run_idx").on(t.runId), index("claims_metric_idx").on(t.runId, t.metricKey)],
);

export const issues = pgTable(
  "issues",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    type: text("type").notNull(),
    severity: text("severity").notNull(),
    metricKey: text("metric_key").notNull(),
    metricFamily: text("metric_family").notNull(),
    title: text("title").notNull(),
    reason: text("reason").notNull(),
    claimIds: jsonb("claim_ids").$type<string[]>().notNull(),
    status: text("status").notNull().default("open"),
    resolution: jsonb("resolution"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("issues_run_idx").on(t.runId)],
);

export const facts = pgTable(
  "facts",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    metricKey: text("metric_key").notNull(),
    status: text("status").notNull(),
    valueNum: doublePrecision("value_num"),
    valueText: text("value_text"),
    qualifier: text("qualifier").notNull().default("exact"),
    competingValues: jsonb("competing_values").$type<{ valueRaw: string; claimIds: string[] }[]>().notNull().default([]),
    definition: text("definition"),
    asOf: text("as_of"),
    supportingClaimIds: jsonb("supporting_claim_ids").$type<string[]>().notNull().default([]),
    supersededClaimIds: jsonb("superseded_claim_ids").$type<string[]>().notNull().default([]),
    openIssueIds: jsonb("open_issue_ids").$type<string[]>().notNull().default([]),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("facts_run_idx").on(t.runId)],
);

export const updateTasks = pgTable(
  "update_tasks",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    factId: text("fact_id").notNull(),
    issueId: text("issue_id").notNull(),
    surface: text("surface").notNull(),
    owner: text("owner").notNull(),
    sourceId: text("source_id").notNull(),
    url: text("url").notNull(),
    currentExcerpt: text("current_excerpt").notNull(),
    action: text("action").notNull(),
    instruction: text("instruction").notNull(),
    status: text("status").notNull().default("todo"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("tasks_run_idx").on(t.runId)],
);

export const decisions = pgTable(
  "decisions",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    issueId: text("issue_id"),
    actor: text("actor").notNull(),
    actorKind: text("actor_kind").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("decisions_run_idx").on(t.runId)],
);
