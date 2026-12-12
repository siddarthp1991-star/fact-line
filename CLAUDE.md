@AGENTS.md

# Factline — Brand Fact Database (BrightEdge PM case study)

Owner: **Siddarth Prabakaran**. This is a prototype for the BrightEdge "Fact Database" PM exercise.
Deadline: **Sat 12 Dec 2026, 8:00 pm IST**. Interviewers will log in with shared credentials and review it.
Read this whole file before writing code. Next.js 16 is installed: read `node_modules/next/dist/docs/` before using
Next APIs (middleware is now `proxy.ts`; `params`/`cookies()` are async).

---

## 1. The brief (summary)

BrightEdge's thesis: a brand could maintain a structured, evidence-backed database of facts about itself that people
and AI systems use across the web, which changes the role of a CMS/DXP. Immediate problem: **company websites
contradict themselves.** Build a prototype that crawls a site, extracts factual claims, and shows what the site
says, where it says it, and where statements may conflict.

Required: (1) fact database with source page + supporting text, (2) a visualization to explore claims and spot
conflicts / ambiguity / stale info, (3) a product POV (standalone fact DB vs CMS layer vs something else).

Seeded BrightEdge observations (do NOT assume they are contradictions — terms and dates differ):
- About page: 2,400 global customers; 57 of the Fortune 100
- CEO bio: 20,000+ digital marketing professionals; 8,400 brands
- Founder Stories ("BrightEdge Today"): 300+ employees; 8,500 brands; 1,000 direct customers

The product must separate **what it knows** (claims + verbatim evidence), **what it suspects** (system issue type
+ reason), and **what needs a human decision** (verdict, canonical value).

Expected flow: enter domain → crawl progress (included/skipped/failed shown) → claims with
subject/predicate/value, claim text, excerpt, URL, page title, observed date, stated date, metric definition,
confidence/review status → explore in visualization → conflicts with context → user labels
**duplicate / compatible / conflicting / stale / unresolved**.

Constraints: polite crawling (public pages, low volume, no auth, respect robots.txt). Mocked data is fine **only
if labelled**. If a crawl fails, show the failure state.

Scoring: product judgment 25%, data modeling & evidence 25%, conflict handling 20%, UX & viz 15%,
execution & communication 15%. Showing uncertainty beats presenting extractions as fact.

---

## 2. Product decisions (agreed — do not change without asking Siddarth)

**Use case:** brand self-serve — a brand maintaining its own facts. (Agency multi-client and a public registry
are future options for the deck only; competitors are deck-only too.)

**Primary persona: Web & AI Visibility Lead** (content governance + SEO/AEO). Runs crawls, triages issues,
fixes pages, publishes approved facts. Other personas (for the deck): Lead Marketing Manager / Brand Manager
(decision owner for canonical values), Legal / compliance, AI agents (non-human consumer).
**In the prototype the same user proposes and approves**; approval is a status label
("Proposed – awaiting Brand Manager" → "Approved"), not a second login.

**Three source tiers** (provenance) — each claim has exactly one:
- **T1 Owned web** — the brand's website. **The only tier crawled live.**
- **T2 Official off-site** — brand-controlled profile fields (LinkedIn About, YouTube channel, G2 vendor profile),
  press releases, filings, exec interviews. **Placeholder tab** with clearly labelled mocked items.
- **T3 Third-party** — news, analysts, blogs, reviews, Reddit/Quora, competitor sites. **Placeholder tab**, mocked + labelled.

Plus two independent dimensions per claim: **claim type** (fact | opinion — opinions are linked, never compared)
and **temporal state** (current | historical | possibly_stale). "Old but true" is a time attribute, not a tier.

**Canonical is a review outcome, never a source property.** Website first: resolve on-site issues → canonical
value → off-site/third-party claims are compared **against the canonical (or best-supported) website value**,
not pairwise. If the on-site metric is unresolved, off-site issues for it show "Blocked: resolve on-site first".

**AI does not recommend values.** AI/system only (a) surfaces issues where user action is expected and
(b) tags the issue type with a plain-language reason. The user decides. Full audit trail
(system flagged / user proposed / user edited / user approved).

**After approval → "Where to update" list:** for an approved fact, list every place that states a non-canonical
value (website pages, brand profiles, third-party) with the action and owner:
- Website → Content team: update value / add definition / mark historical; status todo → done → verified on recrawl
- Official off-site → Marketing/social: update profile field. Press releases & filings are point-in-time:
  **mark historical, don't edit**.
- Third-party → PR/outreach: request correction / publish clarification / ignore low-authority.

---

## 3. App structure (UI)

Style: **Profound (tryprofound.com) aesthetic, Geist as visual reference** — near-black `#08090A` background,
hairline borders, muted grey text, one indigo accent, dense tables, pill badges, sidebar + main panel.
Match the aesthetic only: **no Profound name, logo or copy** (Profound is a BrightEdge competitor).
Product name: **Factline**. Footer/README: "Built by Siddarth Prabakaran".
Components: **shadcn/ui** (hand-written in `src/components/ui`, standard shadcn source — the CLI can be used
locally to add more), **Recharts / Tremor-style** KPI cards, **React Flow** (`@xyflow/react`) for the graph.

Pages:
1. **Login** — credentials (admin + shared reviewer account).
2. **Domains** (home) — list of domains added, last run date, status, issue counts; "Add domain" starts a crawl;
   click a domain to revisit results. Re-crawl creates a new run (history kept).
3. Per-domain workspace with tabs:
   - **Crawl** — progress (discovered / included / skipped / failed / processed), table of pages with status + reason.
   - **Overview** — clickable **scorecard** (claims, metrics, open issues by type, possibly stale, % resolved)
     + **Brand Fact Sheet**: each key fact with value and status badge
     (Canonical / Proposed / Single source (unreviewed) / Disputed → "N values · triage" / Not found).
     Counts and disputed rows link into Issues.
   - **Issues** — three sections in this order: **On-site (website vs itself, live)** → **Official off-site
     (placeholder)** → **Third-party (placeholder)**. Each issue: type badge, severity, reason, side-by-side
     evidence, verdict picker (duplicate/compatible/conflicting/stale/unresolved), canonical value + definition +
     as-of + note → "Propose" → "Approve" → generates update tasks. Audit trail per issue.
   - **Visualizer** — **knowledge graph** (Brand → Fact → Claims → Sources; colour by tier & status; click node →
     evidence drawer) and **timeline** (one row per metric, values on stated/inferred dates, plus an
     **"Undated" lane** — never guess dates).
4. **Evidence drawer** (from anywhere) — verbatim excerpt, excerpt-verified flag, URL, page title, tier,
   observed/stated dates, section heading, confidence.

Every sample/mocked/snapshot view shows a visible label (banner or badge). `run.dataMode` = live | snapshot | sample.

---

## 4. Architecture

- **Next.js 16 + TypeScript + Tailwind v4**, code on GitHub, deployed on **Vercel** (auto-deploy on push).
- **DB: Neon Postgres** (Vercel → Storage) + **Drizzle ORM**. Schema: `src/db/schema.ts` (text ids via `crypto.randomUUID()`).
- **Auth:** credentials login; bcrypt hashes in `users`; signed session cookie (`jose`, `AUTH_SECRET`); route
  protection in `proxy.ts`. Users seeded from env vars (`ADMIN_*`, `REVIEWER_*`) — never commit credentials.
  Only signed-in users can start crawls.
- **LLM: Anthropic API** (`@anthropic-ai/sdk`), server-side only, key in `ANTHROPIC_API_KEY`.
- No web search API needed (website-only scope).

**Crawl pipeline (server):**
1. robots.txt → sitemap(s) (BrightEdge: `https://www.brightedge.com/sitemap.xml`); respect Disallow.
2. Filter URLs by pattern — include about/company/leadership/press/product + a sample of blog; **cap ~50**;
   record the rest as `skipped` with a reason (out of scope / cap reached / robots disallow).
3. Fetch politely (~1 req/s, identifying User-Agent), extract main text (cheerio), store `pageText`.
4. **LLM extraction** into a strict JSON schema matching `Claim` (metricKey from the catalogue in
   `src/lib/model/metrics.ts`, valueRaw/valueNum/qualifier, scopeTerms, verbatim excerpt, section heading,
   claimType, asOf + basis, temporalState, confidence).
5. **Excerpt verification:** reject any claim whose excerpt is not found verbatim (whitespace-normalised) in
   `pageText`; count in `claimsRejected`. This is the key anti-hallucination point for the review.
6. Run `analyze()` (`src/lib/pipeline/analyze.ts`) → issues + facts + system decisions.

**Serverless time limits:** a crawl is a **job processed in small batches**. The client polls
`/api/runs/[id]/step`; each call claims a lease (`crawl_runs.lease_until`), processes the next few pages, updates
counters, returns progress. Resumes if the tab closes.

**Demo safety:** a recorded BrightEdge run ("snapshot") is seeded; if a live crawl fails, show the failure state
and offer the snapshot, clearly labelled.

Env vars (`.env.example`): `DATABASE_URL`, `ANTHROPIC_API_KEY`, `AUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`,
`REVIEWER_EMAIL`, `REVIEWER_PASSWORD`.

---

## 5. Data model (implemented in `src/lib/model/types.ts`)

- **Domain** (hostname, brandName, relationship own|competitor — only own used) → **CrawlRun** (status, dataMode,
  counters, error).
- **Source** — url, title, tier, subtype, fetchStatus (fetched|skipped|failed|mocked), statusReason, observedAt,
  statedDate, claimCount.
- **Claim** — **immutable**: subject, metricKey, valueRaw, valueNum, valueText, qualifier (exact|over|approx|under),
  scopeTerms, claimText, verbatim excerpt, excerptVerified, sectionHeading, claimType, asOf, asOfBasis
  (stated|inferred|unknown), temporalState, extractionConfidence.
- **MetricDefinition** (`metrics.ts`) — look-alike metrics get separate keys in one family:
  customers_total / customers_direct / brands_served / users_professionals / fortune100_customers …
- **Issue** — section (on_site|official_offsite|third_party), type (value_conflict | scope_difference |
  time_difference | possibly_stale | unresolved), severity, reason (describes, never recommends), claimIds,
  status (open | pending_approval | approved | dismissed), resolution (verdict, canonical value, definition,
  asOf, note, proposedBy/At, approvedBy/At).
- **Fact** — status (canonical | proposed | single_source | disputed | not_found), value, competingValues,
  definition, asOf, supporting/superseded claim ids, openIssueIds.
- **UpdateTask** — surface, owner, url, currentExcerpt, action, instruction, status.
- **Decision** — audit log (actor, actorKind system|user, action, summary, time).

**Conflict rules** (`analyze.ts`): compare only within same metric (or declared scope pair); same value incl.
"over"/rounding/wording synonyms → no issue; scope pair (customers vs direct customers) → scope_difference
(or value_conflict if subset > whole); different stated dates → time_difference; ≤5% gap undated →
time_difference (likely); material gap → value_conflict; historical claims excluded; possibly_stale claims
not otherwise covered → possibly_stale; opinions never compared; off-site compared against website values.

---

## 6. Current state of the repo

Done:
- Next.js scaffold, dark theme tokens (`src/app/globals.css`), shadcn primitives (button, card, badge, tabs,
  table, input, textarea, label, separator, sheet, dialog, tooltip, progress, skeleton, select), `src/lib/utils.ts`.
- Data contract, metric catalogue, Drizzle schema, `drizzle.config.ts`, `.env.example`.
- Analyzer + **labelled sample BrightEdge bundle** (`src/data/sample-brightedge.ts`, dataMode "sample").
  Analyzer output on the sample: founder title conflict ("CEO and Founder" on /about/leadership/jim-yu vs
  "Founder and Executive Chairman" on /asset/jim-yu + a help.brightedge.com blog) — high; brands 8,400 vs 8,500 —
  likely time difference; 2,400 customers vs 1,000 direct — scope difference; "over 300 employees" and
  "four offices" on Founder Stories — possibly stale; LinkedIn (501–1,000) and 2024 CEO interview (500) vs
  website 300+ — official off-site (mocked).

- **UI shell** (step 1): Domains, workspace tabs (Overview, Crawl, Issues, Visualizer), evidence drawer, review flow.
  Pure review logic in `src/lib/review/review.ts` (used by both client optimistic updates and the review API).
- **Pipeline** (step 2): `src/lib/pipeline/` — `robots.ts`, `discover.ts` (sitemaps + one-hop links from hub pages,
  path-segment classification, blog/press samples, 50-page cap), `http.ts` (1 req/s, identifying UA), `page-text.ts`,
  `extract.ts` (claude-opus-5-5 structured output, server-side refusal fallback), `verify.ts`, `job.ts` (lease +
  batched steps; extractor injectable for tests). Off-site placeholders are added only for brightedge.com runs.
  Observed on the live site (Dec 2026): leadership bios are not in the sitemap (use "Extra pages" seeds);
  `<main>` on the homepage is a stub, so the content root is chosen by text length.
- **Auth + DB** (step 3, code done, not yet run against a real DB): `src/db/client.ts`, `src/db/repo.ts`,
  `src/proxy.ts`, `/login`, API routes under `src/app/api/`, `scripts/seed.mts` (`npm run db:push`, `npm run db:seed`).

Next:
1. Fill `.env.local` (Neon `DATABASE_URL`, `ANTHROPIC_API_KEY`, user credentials), `npm run db:push && npm run db:seed`,
   run one live BrightEdge crawl locally and check extraction quality and cost.
2. Deploy to Vercel (same env vars), record a live run as the "snapshot" (dataMode `snapshot`), smoke test as reviewer.
3. README (setup + reviewer instructions), `docs/product-note.md`.

The deck and product note are being drafted separately with Claude in claude.ai.

## 7. Working conventions
- Commit in small steps; run `npx tsc --noEmit` and `npm run build` before pushing.
- Never commit secrets; keys live in Vercel env vars / `.env.local`.
- Every mocked/sample item must be visibly labelled in the UI.
- Keep claims immutable; all judgement goes in issues/decisions.
- Plain, specific UI copy; no marketing language.
