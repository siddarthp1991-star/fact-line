/**
 * Deterministic analysis: claims -> issues + facts.
 *
 * Rules (from the product note):
 *  1. Claims are compared only within the same subject + metric (or a declared scope pair).
 *  2. Same metric, same value (allowing "over"/rounding)        -> agree, no issue
 *  3. Declared scope pair (customers vs direct customers)        -> scope_difference
 *  4. Same metric, values differ, both dated differently          -> time_difference
 *  5. Same metric, values differ slightly (<= 5%), undated        -> time_difference (likely)
 *  6. Same metric, values differ materially                       -> value_conflict
 *  7. Claim sits in a historical/dated context but reads current -> possibly_stale
 *  8. Opinions are never compared.
 *  9. Off-site claims are compared against the website's value, not pairwise.
 *
 * The analyzer never recommends a value. Reasons describe the difference only.
 */
import type { Claim, Fact, Issue, IssueSection, IssueType, Severity, Source, Decision } from "@/lib/model/types";
import { METRIC_BY_KEY, METRICS } from "@/lib/model/metrics";

const NEAR_TOLERANCE = 0.05;

/** Metric pairs that measure overlapping populations under different definitions */
export const SCOPE_PAIRS: [broad: string, narrow: string][] = [
  ["customers_total", "customers_direct"],
  ["fortune500_customers", "fortune100_customers"],
];

const SECTION_FOR_TIER: Record<Source["tier"], IssueSection> = {
  T1_owned_web: "on_site",
  T2_official_offsite: "official_offsite",
  T3_third_party: "third_party",
};

export function sameValue(a: Claim, b: Claim): boolean {
  if (a.valueNum !== null && b.valueNum !== null) {
    if (a.valueNum === b.valueNum) return true;
    // "over 20,000" is compatible with 20,500
    const [lo, hi] = a.valueNum < b.valueNum ? [a, b] : [b, a];
    if (lo.qualifier === "over" && hi.valueNum! >= lo.valueNum!) return relDiff(lo.valueNum!, hi.valueNum!) <= NEAR_TOLERANCE;
    if (lo.qualifier === "approx" || hi.qualifier === "approx") return relDiff(lo.valueNum!, hi.valueNum!) <= 0.02;
    return false;
  }
  const ta = normText(a.valueText ?? a.valueRaw);
  const tb = normText(b.valueText ?? b.valueRaw);
  if (ta === tb) return true;
  // "Akshat Jain" vs "Akshat Kumar Jain", "Executive Chairman" vs "Founder and Executive Chairman":
  // the shorter wording is contained in the longer one, so they do not contradict each other
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const sw = short.split(" ").filter(Boolean);
  const lw = new Set(long.split(" "));
  return sw.length >= 2 && sw.every((w) => lw.has(w));
}

/** Tokens of a person's name, for matching "Akshat Jain" with "Akshat Kumar Jain" */
function nameTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1);
}

/**
 * Split a metric's claims into the groups that should be compared with each other:
 * one group for most metrics, one per named subject for per_subject metrics, none for lists.
 */
export function comparisonGroups(metricKey: string, claims: Claim[]): { person: string | null; claims: Claim[] }[] {
  const mode = METRIC_BY_KEY[metricKey]?.compare ?? "single";
  if (mode === "list") return [];
  if (mode === "single") return claims.length ? [{ person: null, claims }] : [];
  const groups: { person: string; tokens: string[]; claims: Claim[] }[] = [];
  for (const c of claims) {
    const t = nameTokens(c.subject);
    const g = groups.find((g) => {
      const [a, b] = g.tokens.length <= t.length ? [g.tokens, t] : [t, g.tokens];
      return a.length > 0 && a.every((w) => b.includes(w)) && (a.length >= 2 || a.length === b.length);
    });
    if (g) {
      g.claims.push(c);
      if (t.length > g.tokens.length) {
        g.tokens = t;
        g.person = c.subject;
      }
    } else groups.push({ person: c.subject, tokens: t, claims: [c] });
  }
  return groups.map(({ person, claims }) => ({ person, claims }));
}

function relDiff(a: number, b: number): number {
  const m = Math.max(Math.abs(a), Math.abs(b));
  return m === 0 ? 0 : Math.abs(a - b) / m;
}

const SYNONYMS: [RegExp, string][] = [
  [/chief executive officer/g, "ceo"],
  [/chief technology officer/g, "cto"],
  [/co-?founder/g, "founder"],
  [/&/g, " and "],
  [/\b(inc|llc|ltd)\b\.?/g, ""],
];
const STOPWORDS = new Set(["and", "the", "of", "a", "an"]);

/** Order- and wording-insensitive comparison key for text values */
function normText(s: string): string {
  let t = s.toLowerCase();
  for (const [re, rep] of SYNONYMS) t = t.replace(re, rep);
  return t
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOPWORDS.has(w))
    .sort()
    .join(" ");
}

function distinctValues(claims: Claim[]): { valueRaw: string; claimIds: string[]; rep: Claim }[] {
  const groups: { valueRaw: string; claimIds: string[]; rep: Claim }[] = [];
  for (const c of claims) {
    const g = groups.find((g) => sameValue(g.rep, c));
    if (g) g.claimIds.push(c.id);
    else groups.push({ valueRaw: c.valueRaw, claimIds: [c.id], rep: c });
  }
  return groups;
}

function pageLabel(c: Claim, sources: Map<string, Source>): string {
  const s = sources.get(c.sourceId);
  return s?.title ?? s?.url ?? "a page";
}

interface AnalyzeInput {
  runId: string;
  subject: string;
  sources: Source[];
  claims: Claim[];
  now?: string;
}

export interface AnalyzeOutput {
  issues: Issue[];
  facts: Fact[];
  decisions: Decision[];
}

export function analyze({ runId, sources, claims, now = new Date().toISOString() }: AnalyzeInput): AnalyzeOutput {
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const facts = claims.filter((c) => c.claimType === "fact");
  const issues: Issue[] = [];
  const tierOf = (c: Claim) => srcById.get(c.sourceId)?.tier ?? "T1_owned_web";

  const onSite = facts.filter((c) => tierOf(c) === "T1_owned_web");
  const offSite = facts.filter((c) => tierOf(c) !== "T1_owned_web");

  const byMetric = new Map<string, Claim[]>();
  for (const c of onSite) {
    if (!byMetric.has(c.metricKey)) byMetric.set(c.metricKey, []);
    byMetric.get(c.metricKey)!.push(c);
  }

  const mkIssue = (
    section: IssueSection,
    type: IssueType,
    severity: Severity,
    metricKey: string,
    title: string,
    reason: string,
    claimIds: string[],
  ): Issue => {
    const metric = METRIC_BY_KEY[metricKey];
    const issue: Issue = {
      id: `${runId}:iss_${section}_${metricKey}_${type}_${issues.length + 1}`,
      runId,
      section,
      type,
      severity,
      metricKey,
      metricFamily: metric?.family ?? "company_profile",
      title,
      reason,
      claimIds,
      status: "open",
      resolution: null,
      createdAt: now,
      updatedAt: now,
    };
    issues.push(issue);
    return issue;
  };

  // --- On-site: same metric comparisons --------------------------------------
  const comparisons = [...byMetric].flatMap(([metricKey, list]) =>
    comparisonGroups(
      metricKey,
      list.filter((c) => c.temporalState !== "historical"),
    ).map((g) => ({ metricKey, ...g })),
  );
  for (const { metricKey, person, claims: current } of comparisons) {
    const label = (METRIC_BY_KEY[metricKey]?.label ?? metricKey) + (person ? ` (${person})` : "");
    const groups = distinctValues(current);

    if (groups.length > 1) {
      const [a, b] = groups;
      const ca = a.rep;
      const cb = b.rep;
      const allIds = groups.flatMap((g) => g.claimIds);
      const valuesStr = groups.map((g) => `“${g.valueRaw}” (${pageLabel(g.rep, srcById)})`).join(" vs ");

      const bothDated = ca.asOf && cb.asOf && ca.asOf !== cb.asOf;
      const numeric = ca.valueNum !== null && cb.valueNum !== null;
      const near = numeric && relDiff(ca.valueNum!, cb.valueNum!) <= NEAR_TOLERANCE;

      if (bothDated) {
        mkIssue(
          "on_site",
          "time_difference",
          "medium",
          metricKey,
          `${label}: values from different dates`,
          `The site states ${valuesStr}. The claims carry different dates, so this is likely growth over time rather than a contradiction. The older value may need updating if it is still presented as current.`,
          allIds,
        );
      } else if (near) {
        mkIssue(
          "on_site",
          "time_difference",
          "medium",
          metricKey,
          `${label}: two close values, neither dated`,
          `The site states ${valuesStr}. The gap is about ${Math.round(relDiff(ca.valueNum!, cb.valueNum!) * 1000) / 10}%, which usually means the pages were updated at different times. Neither page shows a date, so the system cannot tell which is current.`,
          allIds,
        );
      } else {
        mkIssue(
          "on_site",
          "value_conflict",
          METRIC_BY_KEY[metricKey]?.family === "product" && person ? "medium" : "high",
          metricKey,
          `${label}: conflicting values`,
          `The site states ${valuesStr} for the same metric with no qualifier that explains the difference. Readers and AI systems will see two different answers.`,
          allIds,
        );
      }
    }
  }

  // --- On-site: scope pairs (different definitions of overlapping populations)
  for (const [broad, narrow] of SCOPE_PAIRS) {
    const bc = byMetric.get(broad)?.filter((c) => c.temporalState !== "historical") ?? [];
    const nc = byMetric.get(narrow)?.filter((c) => c.temporalState !== "historical") ?? [];
    if (!bc.length || !nc.length) continue;
    const b = bc[0];
    const n = nc[0];
    const bl = METRIC_BY_KEY[broad].label;
    const nl = METRIC_BY_KEY[narrow].label;
    const impossible = b.valueNum !== null && n.valueNum !== null && n.valueNum > b.valueNum;
    mkIssue(
      "on_site",
      impossible ? "value_conflict" : "scope_difference",
      impossible ? "high" : "medium",
      broad,
      impossible ? `${nl} exceeds ${bl.toLowerCase()}` : `${bl} vs ${nl.toLowerCase()}: definitions differ`,
      impossible
        ? `“${n.valueRaw}” ${nl.toLowerCase()} (${pageLabel(n, srcById)}) is larger than “${b.valueRaw}” ${bl.toLowerCase()} (${pageLabel(b, srcById)}). A subset cannot exceed the whole, so at least one value or definition is wrong.`
        : `“${b.valueRaw}” (${pageLabel(b, srcById)}) and “${n.valueRaw}” (${pageLabel(n, srcById)}) use different qualifiers${n.scopeTerms.length ? ` (${n.scopeTerms.join(", ")})` : ""}. Both can be true, but the site never says how they relate, so a reader sees two customer numbers.`,
      [...bc, ...nc].map((c) => c.id),
    );
  }

  // --- On-site: possibly stale claims not already covered by an issue -------
  // A claim is not flagged when a current page states the same value (it is corroborated).
  const covered = new Set(issues.flatMap((i) => i.claimIds));
  const corroborated = new Set(
    comparisons.flatMap(({ claims: g }) =>
      g.filter((c) => c.temporalState === "possibly_stale" && g.some((o) => o.temporalState === "current" && sameValue(o, c))).map((c) => c.id),
    ),
  );
  for (const c of onSite) {
    if (c.temporalState !== "possibly_stale" || covered.has(c.id) || corroborated.has(c.id)) continue;
    if ((METRIC_BY_KEY[c.metricKey]?.compare ?? "single") === "list") continue;
    const perSubject = (METRIC_BY_KEY[c.metricKey]?.compare ?? "single") === "per_subject";
    const label = (METRIC_BY_KEY[c.metricKey]?.label ?? c.metricKey) + (perSubject ? ` (${c.subject})` : "");
    mkIssue(
      "on_site",
      "possibly_stale",
      "low",
      c.metricKey,
      `${label}: may be out of date`,
      `“${c.valueRaw}” appears on ${pageLabel(c, srcById)}${c.sectionHeading ? ` under “${c.sectionHeading}”` : ""}, a page that mixes historical milestones with present-tense statements and shows no update date. It is presented as current, but nothing confirms it is.`,
      [c.id],
    );
  }

  // --- Off-site: compare against the website's value ------------------------
  for (const c of offSite) {
    const mode = METRIC_BY_KEY[c.metricKey]?.compare ?? "single";
    if (mode === "list") continue;
    let siteClaims = (byMetric.get(c.metricKey) ?? []).filter((x) => x.temporalState !== "historical");
    if (mode === "per_subject") {
      const same = comparisonGroups(c.metricKey, [c, ...siteClaims]).find((g) => g.claims.includes(c));
      siteClaims = same?.claims.filter((x) => x !== c) ?? [];
    }
    const section = SECTION_FOR_TIER[tierOf(c)];
    const label = METRIC_BY_KEY[c.metricKey]?.label ?? c.metricKey;
    const src = srcById.get(c.sourceId);
    if (!siteClaims.length) continue; // nothing on-site to compare with
    if (siteClaims.some((s) => sameValue(s, c))) continue;
    mkIssue(
      section,
      c.asOf ? "time_difference" : "value_conflict",
      section === "official_offsite" ? "high" : "medium",
      c.metricKey,
      `${label}: ${src?.title ?? "off-site source"} differs from the website`,
      `${src?.title ?? "This source"} states “${c.valueRaw}”${c.asOf ? ` (as of ${c.asOf})` : ""}, while the website states ${distinctValues(siteClaims)
        .map((g) => `“${g.valueRaw}”`)
        .join(" / ")}. Resolve the website value first, then align this source.`,
      [c.id, ...siteClaims.map((s) => s.id)],
    );
  }

  // --- Facts (Brand Fact Sheet) ---------------------------------------------
  const factRows: Fact[] = [];
  const metricKeys = new Set<string>([...METRICS.filter((m) => m.keyFact).map((m) => m.key), ...byMetric.keys()]);
  for (const metricKey of metricKeys) {
    const list = byMetric.get(metricKey) ?? [];
    const current = list.filter((c) => c.temporalState !== "historical");
    const openIssues = issues.filter(
      (i) => i.section === "on_site" && (i.metricKey === metricKey || i.claimIds.some((id) => list.some((c) => c.id === id))),
    );
    const subjects = comparisonGroups(metricKey, current.length ? current : list);
    if (subjects.length > 1) {
      // Several founders / integrations: the fact sheet shows how many, and each subject is reviewed through its issues
      factRows.push({
        id: `${runId}:fact_${metricKey}`,
        runId,
        metricKey,
        status: openIssues.length ? "disputed" : "single_source",
        valueNum: null,
        valueText: `${subjects.length} ${METRIC_BY_KEY[metricKey]?.pluralLabel ?? "named"}`,
        qualifier: "exact",
        competingValues: subjects.map((g) => ({ valueRaw: g.person ?? "", claimIds: g.claims.map((c) => c.id) })),
        definition: METRIC_BY_KEY[metricKey]?.definition ?? null,
        asOf: null,
        supportingClaimIds: list.map((c) => c.id),
        supersededClaimIds: [],
        openIssueIds: openIssues.map((i) => i.id),
        updatedAt: now,
      });
      continue;
    }
    const groups = distinctValues(current.length ? current : list);
    const top = groups[0]?.rep;
    factRows.push({
      id: `${runId}:fact_${metricKey}`,
      runId,
      metricKey,
      status: !list.length ? "not_found" : openIssues.length ? "disputed" : "single_source",
      valueNum: openIssues.length ? null : top?.valueNum ?? null,
      valueText: openIssues.length ? null : top?.valueText ?? (top && top.valueNum === null ? top.valueRaw : null),
      qualifier: top?.qualifier ?? "exact",
      competingValues: groups.map((g) => ({ valueRaw: g.valueRaw, claimIds: g.claimIds })),
      definition: METRIC_BY_KEY[metricKey]?.definition ?? null,
      asOf: top?.asOf ?? null,
      supportingClaimIds: list.map((c) => c.id),
      supersededClaimIds: [],
      openIssueIds: openIssues.map((i) => i.id),
      updatedAt: now,
    });
  }

  const decisions: Decision[] = issues.map((i, n) => ({
    id: `${runId}:dec_sys_${n + 1}`,
    runId,
    issueId: i.id,
    actor: "system",
    actorKind: "system",
    action: "issue_flagged",
    summary: `Flagged as ${i.type.replace(/_/g, " ")}: ${i.title}`,
    createdAt: now,
  }));

  return { issues, facts: factRows, decisions };
}

export const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
