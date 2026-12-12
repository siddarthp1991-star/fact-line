/**
 * Crawl job, processed in small batches so it fits serverless time limits.
 * The client polls POST /api/runs/[id]/step; each call claims a lease, advances
 * the run by one stage or a few pages, and returns progress. A run resumes if
 * the tab closes: the next poll picks up where the last one stopped.
 *
 *   queued -> discovering -> crawling (N pages per step) -> analyzing -> complete
 *                                                                     \-> failed
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Claim, CrawlRun, Domain, Source } from "@/lib/model/types";
import { analyze, type AnalyzeOutput } from "./analyze";
import { discover } from "./discover";
import { politeFetch, REQUEST_GAP_MS, sleep } from "./http";
import { extractPage } from "./page-text";
import { extractClaims, MAX_PAGE_CHARS } from "./extract";
import { excerptFound, excerptHasContext } from "./verify";
import { offsitePlaceholders } from "@/data/sample-brightedge";

export const PAGES_PER_STEP = 3;
export const LEASE_MS = 280_000;
/** Skipped URLs listed individually per reason; the rest are counted in run notes */
const SKIP_LIST_PER_REASON = 40;

export interface PageResult {
  source: Partial<Source> & { pageText?: string | null };
  claims: Claim[];
  rejected: number;
}

export interface CrawlRepo {
  loadRun(runId: string): Promise<{ run: CrawlRun; domain: Domain } | null>;
  /** Atomically take the lease if free or expired. False if another worker holds it. */
  claimLease(runId: string, ms: number): Promise<boolean>;
  releaseLease(runId: string): Promise<void>;
  patchRun(runId: string, patch: Partial<CrawlRun>): Promise<void>;
  addSources(rows: Source[]): Promise<void>;
  nextPending(runId: string, n: number): Promise<Source[]>;
  savePage(sourceId: string, result: PageResult): Promise<void>;
  loadForAnalysis(runId: string): Promise<{ sources: Source[]; claims: Claim[] }>;
  saveAnalysis(runId: string, out: AnalyzeOutput, extra: { sources: Source[]; claims: Claim[] }): Promise<void>;
}

export interface StepResult {
  status: CrawlRun["status"];
  busy?: boolean; // another poll holds the lease
  message: string;
}

export interface StepDeps {
  extract: typeof extractClaims;
  /** False when no Anthropic credential is configured: the run fails with a clear message */
  extractionConfigured: () => boolean;
}

const defaultDeps: StepDeps = {
  extract: extractClaims,
  extractionConfigured: () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
};

export async function step(repo: CrawlRepo, runId: string, deps: StepDeps = defaultDeps): Promise<StepResult> {
  const loaded = await repo.loadRun(runId);
  if (!loaded) throw new Error("Run not found");
  const { run } = loaded;
  if (run.status === "complete" || run.status === "failed") return { status: run.status, message: "Run finished" };
  if (!(await repo.claimLease(runId, LEASE_MS))) return { status: run.status, busy: true, message: "Another step is running" };

  try {
    if (run.status === "queued" || run.status === "discovering") return await discoverStage(repo, loaded);
    if (run.status === "crawling" || run.status === "extracting") {
      if (!deps.extractionConfigured()) throw new Error("Claim extraction is not configured on this server (ANTHROPIC_API_KEY is not set). No pages were sent for extraction.");
      return await crawlStage(repo, loaded, deps);
    }
    if (run.status === "analyzing") return await analyzeStage(repo, loaded);
    return { status: run.status, message: "Nothing to do" };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await repo.patchRun(runId, { status: "failed", error: message, finishedAt: new Date().toISOString() });
    return { status: "failed", message };
  } finally {
    await repo.releaseLease(runId);
  }
}

// ---------------------------------------------------------------------------

async function discoverStage(repo: CrawlRepo, { run, domain }: { run: CrawlRun; domain: Domain }): Promise<StepResult> {
  await repo.patchRun(run.id, { status: "discovering" });
  const d = await discover(domain.hostname, run.pageLimit);
  const now = new Date().toISOString();

  const seeds = (run.seedUrls ?? []).filter((u) => {
    try {
      const h = new URL(u).hostname.replace(/^www\./, "");
      return h === domain.hostname.replace(/^www\./, "") || h.endsWith(`.${domain.hostname.replace(/^www\./, "")}`);
    } catch {
      return false;
    }
  });
  const seedSet = new Set(seeds.map((u) => u.replace(/\/$/, "")));
  const candidates = d.candidates.filter((c) => !seedSet.has(c.url.replace(/\/$/, "")));

  const mk = (url: string, subtype: Source["subtype"], fetchStatus: Source["fetchStatus"], statusReason: string | null): Source => ({
    id: crypto.randomUUID(),
    runId: run.id,
    url,
    title: null,
    tier: "T1_owned_web",
    subtype,
    fetchStatus,
    statusReason,
    observedAt: null,
    statedDate: null,
    claimCount: 0,
  });

  const rows: Source[] = seeds.map((u) => mk(u, "other_page", "pending", null));
  const perReason = new Map<string, number>();
  let unlisted = 0;
  for (const c of candidates) {
    if (c.include) {
      rows.push(mk(c.url, c.subtype, "pending", null));
      continue;
    }
    const n = perReason.get(c.reason!) ?? 0;
    perReason.set(c.reason!, n + 1);
    if (n < SKIP_LIST_PER_REASON) rows.push(mk(c.url, c.subtype, "skipped", c.reason));
    else unlisted++;
  }
  await repo.addSources(rows);

  const included = rows.filter((r) => r.fetchStatus === "pending").length;
  const skipped = candidates.length - candidates.filter((c) => c.include).length;
  const notes = [
    d.robotsFound ? "robots.txt read and respected" : "No robots.txt found",
    `${d.sitemapsRead.length} sitemap file(s) read`,
    ...d.notes,
    ...(seeds.length ? [`${seeds.length} page(s) added by hand`] : []),
    ...(unlisted
      ? [
          `${unlisted} skipped URLs are counted but not listed individually: ${[...perReason]
            .filter(([, n]) => n > SKIP_LIST_PER_REASON)
            .map(([r, n]) => `${r} (${n})`)
            .join("; ")}`,
        ]
      : []),
  ];
  await repo.patchRun(run.id, {
    status: included ? "crawling" : "failed",
    error: included ? null : "Discovery found no in-scope pages to crawl.",
    finishedAt: included ? null : now,
    pagesDiscovered: candidates.length + seeds.length,
    pagesIncluded: included,
    pagesSkipped: skipped,
    notes,
  });
  return { status: included ? "crawling" : "failed", message: `Discovered ${candidates.length + seeds.length} URLs, ${included} in scope` };
}

async function crawlStage(repo: CrawlRepo, { run, domain }: { run: CrawlRun; domain: Domain }, deps: StepDeps): Promise<StepResult> {
  const batch = await repo.nextPending(run.id, PAGES_PER_STEP);
  if (!batch.length) {
    await repo.patchRun(run.id, { status: "analyzing" });
    return { status: "analyzing", message: "All pages processed" };
  }

  // Fetch sequentially (polite), then extract concurrently (LLM calls do not touch the site)
  const fetched: { src: Source; title: string | null; statedDate: string | null; text: string; observedAt: string }[] = [];
  const results: { id: string; result: PageResult }[] = [];
  for (const src of batch) {
    await sleep(REQUEST_GAP_MS);
    const res = await politeFetch(src.url);
    const observedAt = new Date().toISOString();
    const fail = (fetchStatus: "failed" | "skipped", reason: string) =>
      results.push({ id: src.id, result: { source: { fetchStatus, statusReason: reason, observedAt }, claims: [], rejected: 0 } });

    if (!res.ok) {
      fail("failed", res.status ? `HTTP ${res.status}` : (res.error ?? "Fetch failed"));
      continue;
    }
    if (!/html/i.test(res.contentType)) {
      fail("skipped", `Not an HTML page (${res.contentType || "unknown type"})`);
      continue;
    }
    const finalHost = new URL(res.finalUrl).hostname.replace(/^www\./, "");
    if (!finalHost.endsWith(domain.hostname.replace(/^www\./, ""))) {
      fail("skipped", `Redirected to another domain (${finalHost})`);
      continue;
    }
    const page = extractPage(res.body);
    if (page.text.length < 120) {
      results.push({
        id: src.id,
        result: {
          source: { fetchStatus: "fetched", title: page.title, statedDate: page.statedDate, observedAt, pageText: page.text, statusReason: "Little or no readable text (the page may need JavaScript)" },
          claims: [],
          rejected: 0,
        },
      });
      continue;
    }
    fetched.push({ src, ...page, observedAt });
  }

  const extracted = await Promise.all(
    fetched.map(async (f) => {
      try {
        const out = await deps.extract({ url: f.src.url, title: f.title, statedDate: f.statedDate, brandName: domain.brandName, text: f.text });
        // One line per page so token spend is visible in server logs
        console.log(
          `[extract] run=${run.id} url=${f.src.url} claims=${out.claims.length} input=${out.usage.input} cacheRead=${out.usage.cacheRead} output=${out.usage.output}${out.refused ? " refused" : ""}${out.truncated ? " truncated" : ""}`,
        );
        return { f, out, error: null as string | null };
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error("Claim extraction is not configured: the Anthropic API key is missing or invalid.");
        return { f, out: null, error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );

  for (const { f, out, error } of extracted) {
    if (!out) {
      results.push({
        id: f.src.id,
        result: { source: { fetchStatus: "failed", title: f.title, statedDate: f.statedDate, observedAt: f.observedAt, pageText: f.text, statusReason: `Extraction failed: ${error}` }, claims: [], rejected: 0 },
      });
      continue;
    }
    const seen = new Set<string>();
    const claims: Claim[] = [];
    let rejected = 0;
    for (const x of out.claims) {
      const key = `${x.metricKey}|${x.valueRaw.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const roleAsName = (x.metricKey === "ceo" || x.metricKey === "cto") && /\b(ceo|cto|chief|officer|founder|president|director)\b/i.test(x.valueRaw);
      // An integration or capability quote must name it (list items such as "Splunk" are fine); other quotes need their label
      const entity = x.metricKey === "integration" || x.metricKey === "capability";
      // Capabilities are often named differently in the sentence ("Case management" / "manage cases"): a quote
      // that shares a word of 4+ letters with the name and reads as a phrase is enough
      const quote = x.excerpt.toLowerCase();
      const words = x.subject.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
      const context = entity
        ? quote.includes(x.subject.toLowerCase()) || (excerptHasContext(x.excerpt) && words.some((w) => quote.includes(w.slice(0, 5))))
        : excerptHasContext(x.excerpt);
      const found = excerptFound(x.excerpt, f.text);
      if (!found || !context || roleAsName) {
        console.log(
          `[reject] run=${run.id} url=${f.src.url} metric=${x.metricKey} subject=${JSON.stringify(x.subject)} reason=${!found ? "not_verbatim" : roleAsName ? "role_as_name" : "no_label"} excerpt=${JSON.stringify(x.excerpt.slice(0, 120))}`,
        );
        rejected++;
        continue;
      }
      claims.push({
        id: crypto.randomUUID(),
        runId: run.id,
        sourceId: f.src.id,
        subject: x.subject || domain.brandName,
        metricKey: x.metricKey,
        valueRaw: x.valueRaw,
        valueNum: x.valueNum,
        valueText: x.valueText,
        qualifier: x.qualifier,
        scopeTerms: x.scopeTerms,
        claimText: x.claimText,
        excerpt: x.excerpt,
        excerptVerified: true,
        sectionHeading: x.sectionHeading,
        claimType: x.claimType,
        asOf: x.asOfBasis === "unknown" ? null : x.asOf,
        asOfBasis: x.asOf ? x.asOfBasis : "unknown",
        temporalState: x.temporalState,
        extractionConfidence: Math.max(0, Math.min(1, x.confidence)),
      });
    }
    const notes = [
      out.truncated ? `Text cut to the first ${MAX_PAGE_CHARS.toLocaleString("en-US")} characters for extraction` : null,
      out.refused ? "The model declined to extract from this page" : null,
      rejected ? `${rejected} claim(s) rejected by checks: excerpt not found verbatim, missing its label, or a role given instead of a name` : null,
    ].filter(Boolean);
    results.push({
      id: f.src.id,
      result: {
        source: { fetchStatus: "fetched", title: f.title, statedDate: f.statedDate, observedAt: f.observedAt, pageText: f.text, claimCount: claims.length, statusReason: notes.length ? notes.join(" · ") : null },
        claims,
        rejected,
      },
    });
  }

  for (const r of results) await repo.savePage(r.id, r.result);

  await repo.patchRun(run.id, {
    status: "crawling",
    pagesProcessed: run.pagesProcessed + results.filter((r) => r.result.source.fetchStatus === "fetched").length,
    pagesFailed: run.pagesFailed + results.filter((r) => r.result.source.fetchStatus === "failed").length,
    pagesSkipped: run.pagesSkipped + results.filter((r) => r.result.source.fetchStatus === "skipped").length,
    claimsExtracted: run.claimsExtracted + results.reduce((n, r) => n + r.result.claims.length, 0),
    claimsRejected: run.claimsRejected + results.reduce((n, r) => n + r.result.rejected, 0),
  });
  return { status: "crawling", message: `Processed ${results.length} page(s)` };
}

async function analyzeStage(repo: CrawlRepo, { run, domain }: { run: CrawlRun; domain: Domain }): Promise<StepResult> {
  const { sources, claims } = await repo.loadForAnalysis(run.id);
  const ok = sources.filter((s) => s.fetchStatus === "fetched");
  if (!ok.length) {
    await repo.patchRun(run.id, { status: "failed", error: "No pages could be fetched.", finishedAt: new Date().toISOString() });
    return { status: "failed", message: "No pages could be fetched" };
  }
  // Off-site tiers are placeholders: only the BrightEdge demo has labelled mocked items
  const extra = /(^|\.)brightedge\.com$/.test(domain.hostname) ? offsitePlaceholders(run.id) : { sources: [], claims: [] };
  const out = analyze({ runId: run.id, subject: domain.brandName, sources: [...sources, ...extra.sources], claims: [...claims, ...extra.claims] });
  await repo.saveAnalysis(run.id, out, extra);
  await repo.patchRun(run.id, { status: "complete", finishedAt: new Date().toISOString() });
  return { status: "complete", message: `${out.issues.length} issue(s) flagged` };
}
