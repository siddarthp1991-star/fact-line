/**
 * Persistence for runs, review state and the crawl job (Neon Postgres via Drizzle).
 * Row <-> model mapping lives here; the rest of the app works with model types.
 */
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Claim, CrawlRun, Decision, Domain, Fact, Issue, RunBundle, Source, UpdateTask } from "@/lib/model/types";
import type { CrawlRepo, PageResult } from "@/lib/pipeline/job";
import type { AnalyzeOutput } from "@/lib/pipeline/analyze";
import { db, schema as t } from "./client";

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

type RunRow = typeof t.crawlRuns.$inferSelect;
type SourceRow = typeof t.sources.$inferSelect;

const toRun = (r: RunRow): CrawlRun => ({
  id: r.id,
  domainId: r.domainId,
  status: r.status as CrawlRun["status"],
  dataMode: r.dataMode as CrawlRun["dataMode"],
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  pageLimit: r.pageLimit,
  pagesDiscovered: r.pagesDiscovered,
  pagesIncluded: r.pagesIncluded,
  pagesSkipped: r.pagesSkipped,
  pagesFailed: r.pagesFailed,
  pagesProcessed: r.pagesProcessed,
  claimsExtracted: r.claimsExtracted,
  claimsRejected: r.claimsRejected,
  error: r.error,
  createdBy: r.createdBy,
  seedUrls: r.seedUrls,
  notes: r.notes,
});

const toSource = (r: SourceRow): Source => ({
  id: r.id,
  runId: r.runId,
  url: r.url,
  title: r.title,
  tier: r.tier as Source["tier"],
  subtype: r.subtype as Source["subtype"],
  fetchStatus: r.fetchStatus as Source["fetchStatus"],
  statusReason: r.statusReason,
  observedAt: r.observedAt,
  statedDate: r.statedDate,
  claimCount: r.claimCount,
});

const toClaim = (r: typeof t.claims.$inferSelect): Claim => ({
  id: r.id,
  runId: r.runId,
  sourceId: r.sourceId,
  subject: r.subject,
  metricKey: r.metricKey,
  valueRaw: r.valueRaw,
  valueNum: r.valueNum,
  valueText: r.valueText,
  qualifier: r.qualifier as Claim["qualifier"],
  scopeTerms: r.scopeTerms,
  claimText: r.claimText,
  excerpt: r.excerpt,
  excerptVerified: r.excerptVerified,
  sectionHeading: r.sectionHeading,
  claimType: r.claimType as Claim["claimType"],
  asOf: r.asOf,
  asOfBasis: r.asOfBasis as Claim["asOfBasis"],
  temporalState: r.temporalState as Claim["temporalState"],
  extractionConfidence: r.extractionConfidence,
});

const toDomain = (r: typeof t.domains.$inferSelect): Domain => ({
  id: r.id,
  hostname: r.hostname,
  brandName: r.brandName,
  relationship: r.relationship as Domain["relationship"],
  createdBy: r.createdBy,
  createdAt: r.createdAt,
  latestRunId: r.latestRunId,
});

const runRow = (r: CrawlRun) => ({
  id: r.id,
  domainId: r.domainId,
  status: r.status,
  dataMode: r.dataMode,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  pageLimit: r.pageLimit,
  pagesDiscovered: r.pagesDiscovered,
  pagesIncluded: r.pagesIncluded,
  pagesSkipped: r.pagesSkipped,
  pagesFailed: r.pagesFailed,
  pagesProcessed: r.pagesProcessed,
  claimsExtracted: r.claimsExtracted,
  claimsRejected: r.claimsRejected,
  error: r.error,
  createdBy: r.createdBy,
  seedUrls: r.seedUrls ?? [],
  notes: r.notes ?? [],
});

const issueRow = (i: Issue) => ({ ...i, resolution: i.resolution as unknown });
const factRow = (f: Fact) => f;

/** Insert in chunks: Neon HTTP has a request size limit */
async function insertChunked<T>(rows: T[], fn: (chunk: T[]) => Promise<unknown>, size = 200) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

// ---------------------------------------------------------------------------
// Reads for the UI
// ---------------------------------------------------------------------------

export interface DomainSummary {
  domain: Domain;
  runs: CrawlRun[]; // newest first
  openIssues: number;
  highIssues: number;
  claims: number;
}

export async function listDomains(): Promise<DomainSummary[]> {
  const d = db();
  const domains = await d.select().from(t.domains).orderBy(asc(t.domains.createdAt));
  if (!domains.length) return [];
  const runs = await d.select().from(t.crawlRuns).orderBy(desc(t.crawlRuns.startedAt));
  const counts = await d
    .select({
      runId: t.issues.runId,
      open: sql<number>`count(*) filter (where ${t.issues.status} in ('open','pending_approval'))`.mapWith(Number),
      high: sql<number>`count(*) filter (where ${t.issues.status} in ('open','pending_approval') and ${t.issues.severity} = 'high')`.mapWith(Number),
    })
    .from(t.issues)
    .groupBy(t.issues.runId);
  const claimCounts = await d
    .select({ runId: t.claims.runId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(t.claims)
    .groupBy(t.claims.runId);

  return domains.map((row) => {
    const domain = toDomain(row);
    const latest = domain.latestRunId;
    const c = counts.find((x) => x.runId === latest);
    return {
      domain,
      runs: runs.filter((r) => r.domainId === domain.id).map(toRun),
      openIssues: c?.open ?? 0,
      highIssues: c?.high ?? 0,
      claims: claimCounts.find((x) => x.runId === latest)?.n ?? 0,
    };
  });
}

export async function getBundle(runId: string): Promise<RunBundle | null> {
  const d = db();
  const [run] = await d.select().from(t.crawlRuns).where(eq(t.crawlRuns.id, runId));
  if (!run) return null;
  const [domain] = await d.select().from(t.domains).where(eq(t.domains.id, run.domainId));
  const [sources, claims, issues, facts, tasks, decisions] = await Promise.all([
    d
      .select({
        id: t.sources.id,
        runId: t.sources.runId,
        url: t.sources.url,
        title: t.sources.title,
        tier: t.sources.tier,
        subtype: t.sources.subtype,
        fetchStatus: t.sources.fetchStatus,
        statusReason: t.sources.statusReason,
        observedAt: t.sources.observedAt,
        statedDate: t.sources.statedDate,
        claimCount: t.sources.claimCount,
        pageText: sql<null>`null`,
      })
      .from(t.sources)
      .where(eq(t.sources.runId, runId)),
    d.select().from(t.claims).where(eq(t.claims.runId, runId)),
    d.select().from(t.issues).where(eq(t.issues.runId, runId)),
    d.select().from(t.facts).where(eq(t.facts.runId, runId)),
    d.select().from(t.updateTasks).where(eq(t.updateTasks.runId, runId)),
    d.select().from(t.decisions).where(eq(t.decisions.runId, runId)).orderBy(asc(t.decisions.createdAt)),
  ]);
  return {
    domain: toDomain(domain),
    run: toRun(run),
    sources: sources.map(toSource),
    claims: claims.map(toClaim),
    issues: issues as unknown as Issue[],
    facts: facts as unknown as Fact[],
    tasks: tasks as unknown as UpdateTask[],
    decisions: decisions as unknown as Decision[],
  };
}

export async function getRunSummary(runId: string): Promise<CrawlRun | null> {
  const [run] = await db().select().from(t.crawlRuns).where(eq(t.crawlRuns.id, runId));
  return run ? toRun(run) : null;
}

// ---------------------------------------------------------------------------
// Writes: domains and runs
// ---------------------------------------------------------------------------

export async function createRun(opts: {
  hostname: string;
  brandName: string;
  seedUrls: string[];
  createdBy: string;
  pageLimit?: number;
}): Promise<{ domainId: string; runId: string }> {
  const d = db();
  // brightedge.com and www.brightedge.com are the same site: reuse the existing domain either way
  const bare = opts.hostname.replace(/^www\./, "");
  const [existing] = await d
    .select()
    .from(t.domains)
    .where(inArray(t.domains.hostname, [bare, `www.${bare}`]));
  const domainId = existing?.id ?? crypto.randomUUID();
  if (!existing) {
    await d.insert(t.domains).values({ id: domainId, hostname: opts.hostname, brandName: opts.brandName, createdBy: opts.createdBy });
  }
  const runId = crypto.randomUUID();
  await d.insert(t.crawlRuns).values({
    id: runId,
    domainId,
    status: "queued",
    dataMode: "live",
    pageLimit: opts.pageLimit ?? 100,
    createdBy: opts.createdBy,
    seedUrls: opts.seedUrls,
  });
  await d.update(t.domains).set({ latestRunId: runId }).where(eq(t.domains.id, domainId));
  return { domainId, runId };
}

/** Insert a complete bundle (seed sample / recorded snapshot). Replaces a run with the same id. */
export async function insertBundle(b: RunBundle): Promise<void> {
  const d = db();
  const [existing] = await d.select().from(t.domains).where(eq(t.domains.hostname, b.domain.hostname));
  const domainId = existing?.id ?? b.domain.id;
  if (!existing) {
    await d.insert(t.domains).values({ ...b.domain, id: domainId, latestRunId: null });
  }
  await d.delete(t.crawlRuns).where(eq(t.crawlRuns.id, b.run.id));
  await d.insert(t.crawlRuns).values({ ...runRow(b.run), domainId });
  await insertChunked(b.sources, (c) => d.insert(t.sources).values(c));
  await insertChunked(b.claims, (c) => d.insert(t.claims).values(c));
  await insertChunked(b.issues.map(issueRow), (c) => d.insert(t.issues).values(c));
  await insertChunked(b.facts.map(factRow), (c) => d.insert(t.facts).values(c));
  await insertChunked(b.tasks, (c) => d.insert(t.updateTasks).values(c));
  await insertChunked(b.decisions, (c) => d.insert(t.decisions).values(c));
  // Only point the domain at this run if it has no live run yet
  const [dom] = await d.select().from(t.domains).where(eq(t.domains.id, domainId));
  if (!dom.latestRunId) await d.update(t.domains).set({ latestRunId: b.run.id }).where(eq(t.domains.id, domainId));
}

// ---------------------------------------------------------------------------
// Writes: review state (diff the bundle before / after a review action)
// ---------------------------------------------------------------------------

export async function persistReview(before: RunBundle, after: RunBundle): Promise<void> {
  const d = db();
  const runId = after.run.id;

  for (const i of after.issues) {
    const prev = before.issues.find((x) => x.id === i.id);
    if (prev && prev.updatedAt === i.updatedAt && prev.status === i.status) continue;
    await d
      .update(t.issues)
      .set({ status: i.status, resolution: i.resolution as unknown, updatedAt: i.updatedAt })
      .where(and(eq(t.issues.id, i.id), eq(t.issues.runId, runId)));
  }

  for (const f of after.facts) {
    const prev = before.facts.find((x) => x.id === f.id);
    if (prev && JSON.stringify(prev) === JSON.stringify(f)) continue;
    await d.update(t.facts).set(f).where(eq(t.facts.id, f.id));
  }

  const removedTasks = before.tasks.filter((x) => !after.tasks.some((y) => y.id === x.id)).map((x) => x.id);
  if (removedTasks.length) await d.delete(t.updateTasks).where(inArray(t.updateTasks.id, removedTasks));
  const newTasks = after.tasks.filter((x) => !before.tasks.some((y) => y.id === x.id));
  if (newTasks.length) await d.insert(t.updateTasks).values(newTasks);
  for (const task of after.tasks) {
    const prev = before.tasks.find((x) => x.id === task.id);
    if (prev && prev.status !== task.status)
      await d.update(t.updateTasks).set({ status: task.status, updatedAt: task.updatedAt }).where(eq(t.updateTasks.id, task.id));
  }

  const newDecisions = after.decisions.filter((x) => !before.decisions.some((y) => y.id === x.id));
  if (newDecisions.length) await d.insert(t.decisions).values(newDecisions);
}

// ---------------------------------------------------------------------------
// Crawl job repository
// ---------------------------------------------------------------------------

export const crawlRepo: CrawlRepo = {
  async loadRun(runId) {
    const d = db();
    const [run] = await d.select().from(t.crawlRuns).where(eq(t.crawlRuns.id, runId));
    if (!run) return null;
    const [domain] = await d.select().from(t.domains).where(eq(t.domains.id, run.domainId));
    return { run: toRun(run), domain: toDomain(domain) };
  },

  async claimLease(runId, ms) {
    const until = new Date(Date.now() + ms).toISOString();
    const now = new Date().toISOString();
    const rows = await db()
      .update(t.crawlRuns)
      .set({ leaseUntil: until })
      .where(and(eq(t.crawlRuns.id, runId), or(isNull(t.crawlRuns.leaseUntil), lt(t.crawlRuns.leaseUntil, now))))
      .returning({ id: t.crawlRuns.id });
    return rows.length > 0;
  },

  async releaseLease(runId) {
    await db().update(t.crawlRuns).set({ leaseUntil: null }).where(eq(t.crawlRuns.id, runId));
  },

  async patchRun(runId, patch) {
    const { id: _id, domainId: _d, ...rest } = patch;
    if (Object.keys(rest).length) await db().update(t.crawlRuns).set(rest).where(eq(t.crawlRuns.id, runId));
  },

  async addSources(rows) {
    const d = db();
    await insertChunked(rows, (c) => d.insert(t.sources).values(c));
  },

  async nextPending(runId, n) {
    const rows = await db()
      .select()
      .from(t.sources)
      .where(and(eq(t.sources.runId, runId), eq(t.sources.fetchStatus, "pending")))
      .limit(n);
    return rows.map(toSource);
  },

  async savePage(sourceId, result: PageResult) {
    const d = db();
    const { id: _id, runId: _r, ...patch } = result.source;
    await d.update(t.sources).set(patch).where(eq(t.sources.id, sourceId));
    if (result.claims.length) await d.insert(t.claims).values(result.claims);
  },

  async loadForAnalysis(runId) {
    const d = db();
    const [sources, claims] = await Promise.all([
      d.select().from(t.sources).where(eq(t.sources.runId, runId)),
      d.select().from(t.claims).where(eq(t.claims.runId, runId)),
    ]);
    return { sources: sources.map(toSource), claims: claims.map(toClaim) };
  },

  async saveAnalysis(runId, out: AnalyzeOutput, extra) {
    const d = db();
    // Idempotent: a retried analysis replaces the previous output
    await d.delete(t.issues).where(eq(t.issues.runId, runId));
    await d.delete(t.facts).where(eq(t.facts.runId, runId));
    await d.delete(t.decisions).where(eq(t.decisions.runId, runId));
    await d.delete(t.sources).where(and(eq(t.sources.runId, runId), eq(t.sources.fetchStatus, "mocked")));
    if (extra.sources.length) {
      await d.insert(t.sources).values(extra.sources.map((s) => ({ ...s, claimCount: extra.claims.filter((c) => c.sourceId === s.id).length })));
      await d.insert(t.claims).values(extra.claims);
    }
    await insertChunked(out.issues.map(issueRow), (c) => d.insert(t.issues).values(c));
    await insertChunked(out.facts, (c) => d.insert(t.facts).values(c));
    await insertChunked(out.decisions, (c) => d.insert(t.decisions).values(c));
  },
};
