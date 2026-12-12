/**
 * Human review flow (deterministic, no LLM).
 *
 *  open --propose--> pending_approval --approve--> approved (+ update tasks)
 *    ^                    |                            |
 *    +------ reopen ------+------------ reopen --------+
 *
 * "unresolved" is a verdict that records a note but keeps the issue open.
 * Every transition appends a Decision (audit trail). Claims are never modified.
 */
import type {
  Claim,
  Decision,
  DecisionAction,
  Fact,
  Issue,
  IssueResolution,
  RunBundle,
  UpdateTask,
  UpdateTaskStatus,
  ValueQualifier,
  Verdict,
} from "@/lib/model/types";
import { METRIC_BY_KEY } from "@/lib/model/metrics";
import { analyze, comparisonGroups, sameValue } from "@/lib/pipeline/analyze";
import { formatNumber } from "@/lib/utils";

/** Placeholder identity until auth lands (step 3). */
export const CURRENT_USER = "you (local session)";

export interface ResolutionInput {
  verdict: Verdict;
  /** Free text as typed; parsed to a number for count/year metrics */
  value: string;
  qualifier: ValueQualifier;
  definition: string;
  asOf: string;
  note: string;
}

export const VERDICTS: { value: Verdict; label: string; help: string }[] = [
  { value: "duplicate", label: "Duplicate", help: "The same fact stated more than once. The values agree." },
  { value: "compatible", label: "Compatible", help: "Both can be true. They measure different things or use different scopes." },
  { value: "conflicting", label: "Conflicting", help: "At least one statement is wrong." },
  { value: "stale", label: "Stale", help: "One statement was true once and is now out of date." },
  { value: "unresolved", label: "Unresolved", help: "Not enough information to decide yet. The issue stays open." },
];

/** Returns an error message, or null when the input can be submitted. */
export function validateResolution(input: ResolutionInput): string | null {
  const v = input.verdict;
  if ((v === "duplicate" || v === "conflicting" || v === "stale") && !input.value.trim())
    return "Enter the canonical value for this verdict.";
  if (v === "compatible" && !input.definition.trim())
    return "Write a definition that explains how the statements relate.";
  if (v === "unresolved" && !input.note.trim()) return "Add a note saying what is missing.";
  return null;
}

export function parseValue(metricKey: string, raw: string): { num: number | null; text: string | null } {
  const unit = METRIC_BY_KEY[metricKey]?.unit ?? "text";
  const t = raw.trim();
  if (!t) return { num: null, text: null };
  if (unit === "count" || unit === "year" || unit === "percent") {
    const n = Number(t.replace(/[,\s+~]/g, ""));
    if (Number.isFinite(n)) return { num: n, text: null };
  }
  return { num: null, text: t };
}

export function displayValue(num: number | null, text: string | null, qualifier: ValueQualifier = "exact"): string {
  if (num === null) return text ?? "—";
  const f = formatNumber(num);
  if (qualifier === "over") return `${f}+`;
  if (qualifier === "approx") return `~${f}`;
  if (qualifier === "under") return `under ${f}`;
  return f;
}

// ---------------------------------------------------------------------------

function decision(
  b: RunBundle,
  issueId: string | null,
  action: DecisionAction,
  summary: string,
  actor: string,
  now: string,
): Decision {
  return {
    id: `${b.run.id}:dec_${b.decisions.length + 1}_${now}`,
    runId: b.run.id,
    issueId,
    actor,
    actorKind: actor === "system" ? "system" : "user",
    action,
    summary,
    createdAt: now,
  };
}

function patchIssue(b: RunBundle, issueId: string, fn: (i: Issue) => Issue): Issue[] {
  return b.issues.map((i) => (i.id === issueId ? fn(i) : i));
}

export function proposeResolution(
  b: RunBundle,
  issueId: string,
  input: ResolutionInput,
  actor: string,
  now: string,
): RunBundle {
  const issue = b.issues.find((i) => i.id === issueId);
  if (!issue) return b;
  const { num, text } = parseValue(issue.metricKey, input.value);
  const resolution: IssueResolution = {
    verdict: input.verdict,
    canonicalValueNum: num,
    canonicalValueText: text,
    canonicalQualifier: input.qualifier,
    definition: input.definition.trim() || null,
    asOf: input.asOf.trim() || null,
    note: input.note.trim() || null,
    proposedBy: actor,
    proposedAt: now,
    approvedBy: null,
    approvedAt: null,
  };
  const unresolved = input.verdict === "unresolved";
  const editing = issue.status === "pending_approval" || issue.resolution !== null;
  const valueStr = num !== null || text ? ` · value ${displayValue(num, text, input.qualifier)}` : "";
  const summary = unresolved
    ? `Marked unresolved: ${resolution.note}`
    : `${editing ? "Edited" : "Proposed"} verdict “${input.verdict}”${valueStr}${resolution.definition ? " · definition added" : ""}`;

  const next: RunBundle = {
    ...b,
    issues: patchIssue(b, issueId, (i) => ({
      ...i,
      status: unresolved ? "open" : "pending_approval",
      resolution,
      updatedAt: now,
    })),
    decisions: [
      ...b.decisions,
      decision(b, issueId, editing ? "resolution_edited" : "resolution_proposed", summary, actor, now),
    ],
  };
  return { ...next, facts: recomputeFacts(next) };
}

export function approveResolution(b: RunBundle, issueId: string, actor: string, now: string): RunBundle {
  const issue = b.issues.find((i) => i.id === issueId);
  if (!issue || issue.status !== "pending_approval" || !issue.resolution) return b;
  const approved: Issue = {
    ...issue,
    status: "approved",
    resolution: { ...issue.resolution, approvedBy: actor, approvedAt: now },
    updatedAt: now,
  };
  const issues = b.issues.map((i) => (i.id === issueId ? approved : i));
  const newTasks = generateTasks({ ...b, issues }, approved, now);
  const next: RunBundle = {
    ...b,
    issues,
    tasks: [...b.tasks, ...newTasks],
    decisions: [
      ...b.decisions,
      decision(
        b,
        issueId,
        "resolution_approved",
        `Approved as Brand Manager${newTasks.length ? ` · ${newTasks.length} update task${newTasks.length === 1 ? "" : "s"} created` : " · no pages need updating"}`,
        actor,
        now,
      ),
    ],
  };
  return { ...next, facts: recomputeFacts(next) };
}

export function reopenIssue(b: RunBundle, issueId: string, actor: string, now: string): RunBundle {
  const issue = b.issues.find((i) => i.id === issueId);
  if (!issue) return b;
  const next: RunBundle = {
    ...b,
    issues: patchIssue(b, issueId, (i) => ({ ...i, status: "open", updatedAt: now })),
    // Tasks from the earlier approval are no longer backed by an approved value
    tasks: b.tasks.filter((t) => t.issueId !== issueId || t.status !== "todo"),
    decisions: [...b.decisions, decision(b, issueId, "issue_reopened", "Reopened for review", actor, now)],
  };
  return { ...next, facts: recomputeFacts(next) };
}

export function setTaskStatus(
  b: RunBundle,
  taskId: string,
  status: UpdateTaskStatus,
  actor: string,
  now: string,
): RunBundle {
  const task = b.tasks.find((t) => t.id === taskId);
  if (!task || task.status === status) return b;
  return {
    ...b,
    tasks: b.tasks.map((t) => (t.id === taskId ? { ...t, status, updatedAt: now } : t)),
    decisions: [
      ...b.decisions,
      decision(b, task.issueId, "task_status_changed", `Task “${task.instruction}” → ${status}`, actor, now),
    ],
  };
}

// ---------------------------------------------------------------------------
// Blocking: off-site issues wait for the on-site value
// ---------------------------------------------------------------------------

/** On-site issues for a metric that are not yet approved (open or pending). */
export function unresolvedOnSite(b: RunBundle, metricKey: string): Issue[] {
  return b.issues.filter(
    (i) => i.section === "on_site" && i.metricKey === metricKey && i.status !== "approved" && i.status !== "dismissed",
  );
}

export function isBlocked(b: RunBundle, issue: Issue): boolean {
  return issue.section !== "on_site" && unresolvedOnSite(b, issue.metricKey).length > 0;
}

// ---------------------------------------------------------------------------
// Facts: analyzer baseline + review overlay
// ---------------------------------------------------------------------------

function approvedResolutionFor(b: RunBundle, metricKey: string): IssueResolution | null {
  const approved = b.issues
    .filter((i) => i.section === "on_site" && i.metricKey === metricKey && i.status === "approved" && i.resolution)
    .sort((x, y) => (x.resolution!.approvedAt ?? "").localeCompare(y.resolution!.approvedAt ?? ""));
  return approved.at(-1)?.resolution ?? null;
}

function isAggregate(b: RunBundle, f: Fact): boolean {
  if ((METRIC_BY_KEY[f.metricKey]?.compare ?? "single") !== "per_subject") return false;
  const claims = b.claims.filter((c) => c.metricKey === f.metricKey && c.claimType === "fact" && c.temporalState !== "historical");
  return comparisonGroups(f.metricKey, claims).length > 1;
}

/** For per-subject metrics: the claims about the same subject as the issue (e.g. the same integration) */
function subjectClaims(b: RunBundle, issue: Issue): Claim[] | null {
  if ((METRIC_BY_KEY[issue.metricKey]?.compare ?? "single") !== "per_subject") return null;
  const claims = b.claims.filter((c) => c.metricKey === issue.metricKey && c.claimType === "fact" && c.temporalState !== "historical");
  const g = comparisonGroups(issue.metricKey, claims).find((g) => g.claims.some((c) => issue.claimIds.includes(c.id)));
  return g ? g.claims : null;
}

export function recomputeFacts(b: RunBundle): Fact[] {
  const base = analyze({ runId: b.run.id, subject: b.domain.brandName, sources: b.sources, claims: b.claims }).facts;
  return base.map((f) => {
    const onSite = b.issues.filter(
      (i) =>
        i.section === "on_site" &&
        (i.metricKey === f.metricKey || i.claimIds.some((id) => f.supportingClaimIds.includes(id))),
    );
    const open = onSite.filter((i) => i.status === "open");
    const pending = onSite.filter((i) => i.status === "pending_approval");
    const resolution = approvedResolutionFor(b, f.metricKey);
    const updatedAt = [f.updatedAt, ...onSite.map((i) => i.updatedAt)].sort().at(-1)!;

    if (open.length) return { ...f, status: "disputed", openIssueIds: open.map((i) => i.id), updatedAt };
    // Several subjects (integrations, founders): each is settled through its own issue; the row keeps its count
    if (isAggregate(b, f)) return { ...f, status: pending.length ? "proposed" : "single_source", openIssueIds: [], updatedAt };
    if (pending.length) {
      const r = pending[0].resolution!;
      return {
        ...f,
        status: "proposed",
        valueNum: r.canonicalValueNum ?? f.valueNum,
        valueText: r.canonicalValueText ?? f.valueText,
        qualifier: r.canonicalValueNum !== null || r.canonicalValueText ? r.canonicalQualifier : f.qualifier,
        definition: r.definition ?? f.definition,
        asOf: r.asOf ?? f.asOf,
        openIssueIds: [],
        updatedAt,
      };
    }
    if (resolution) {
      const hasValue = resolution.canonicalValueNum !== null || resolution.canonicalValueText !== null;
      // No value given (e.g. "compatible" + definition): keep what the site states for this metric.
      const rep = b.claims.find((c) => c.id === f.competingValues[0]?.claimIds[0]);
      const valueNum = hasValue ? resolution.canonicalValueNum : (rep?.valueNum ?? null);
      const valueText = hasValue
        ? resolution.canonicalValueText
        : (rep?.valueText ?? (rep && rep.valueNum === null ? rep.valueRaw : null));
      const qualifier = hasValue ? resolution.canonicalQualifier : (rep?.qualifier ?? f.qualifier);
      const probe = canonicalProbe(f.metricKey, valueNum, valueText, qualifier);
      const metricClaims = b.claims.filter((c) => c.metricKey === f.metricKey && c.claimType === "fact");
      return {
        ...f,
        status: "canonical",
        valueNum,
        valueText,
        qualifier,
        definition: resolution.definition ?? f.definition,
        asOf: resolution.asOf ?? f.asOf,
        supportingClaimIds: metricClaims.filter((c) => matches(c, probe)).map((c) => c.id),
        supersededClaimIds: metricClaims.filter((c) => !matches(c, probe)).map((c) => c.id),
        openIssueIds: [],
        updatedAt,
      };
    }
    if (f.status === "disputed") {
      // Every related issue was settled under another metric (e.g. a scope pair). Fall back to what the site says.
      const rep = b.claims.find((c) => c.id === f.competingValues[0]?.claimIds[0]);
      return {
        ...f,
        status: f.competingValues.length === 1 ? "single_source" : "disputed",
        valueNum: rep?.valueNum ?? null,
        valueText: rep?.valueText ?? (rep && rep.valueNum === null ? rep.valueRaw : null),
        qualifier: rep?.qualifier ?? f.qualifier,
        openIssueIds: [],
        updatedAt,
      };
    }
    return f;
  });
}

// ---------------------------------------------------------------------------
// "Where to update" tasks
// ---------------------------------------------------------------------------

/** A synthetic claim holding the canonical value, so the analyzer's comparison rules apply. */
function canonicalProbe(metricKey: string, num: number | null, text: string | null, qualifier: ValueQualifier): Claim {
  return {
    id: "canonical",
    runId: "",
    sourceId: "",
    subject: "",
    metricKey,
    valueRaw: text ?? String(num ?? ""),
    valueNum: num,
    valueText: text,
    qualifier,
    scopeTerms: [],
    claimText: "",
    excerpt: "",
    excerptVerified: true,
    sectionHeading: null,
    claimType: "fact",
    asOf: null,
    asOfBasis: "unknown",
    temporalState: "current",
    extractionConfidence: 1,
  };
}

function matches(c: Claim, probe: Claim): boolean {
  if (probe.valueNum === null && probe.valueText === null) return true;
  return sameValue(c, probe);
}

const POINT_IN_TIME = new Set(["press_release", "regulatory_filing", "exec_interview"]);

export function generateTasks(b: RunBundle, issue: Issue, now: string): UpdateTask[] {
  const r = issue.resolution;
  if (!r) return [];
  const srcById = new Map(b.sources.map((s) => [s.id, s]));
  const hasValue = r.canonicalValueNum !== null || r.canonicalValueText !== null;
  const canonical = displayValue(r.canonicalValueNum, r.canonicalValueText, r.canonicalQualifier);
  const probe = canonicalProbe(issue.metricKey, r.canonicalValueNum, r.canonicalValueText, r.canonicalQualifier);
  const tierOf = (c: Claim) => srcById.get(c.sourceId)?.tier ?? "T1_owned_web";

  // On-site approval reaches every surface that states this metric (for per-subject metrics, this subject);
  // off-site approval only its own claims.
  const sameSubject = issue.section === "on_site" ? subjectClaims(b, issue) : null;
  const scope: Claim[] = sameSubject
    ? sameSubject
    : issue.section === "on_site"
      ? [
          ...b.claims.filter(
            (c) => c.metricKey === issue.metricKey && c.claimType === "fact" && c.temporalState !== "historical",
          ),
          ...b.claims.filter((c) => issue.claimIds.includes(c.id) && c.metricKey !== issue.metricKey),
        ]
      : b.claims.filter((c) => issue.claimIds.includes(c.id) && tierOf(c) !== "T1_owned_web");

  const existing = new Set(b.tasks.map((t) => `${t.sourceId}|${t.currentExcerpt}`));
  const tasks: UpdateTask[] = [];
  const seen = new Set<string>();

  for (const c of scope) {
    const src = srcById.get(c.sourceId);
    if (!src) continue;
    const key = `${src.id}|${c.excerpt}`;
    if (seen.has(key) || existing.has(key)) continue;

    const sameMetric = c.metricKey === issue.metricKey;
    const differs = sameMetric && hasValue && !matches(c, probe);
    const needsDefinition = r.verdict === "compatible" && r.definition && tierOf(c) === "T1_owned_web";
    if (!differs && !needsDefinition) continue;
    seen.add(key);

    const base = {
      id: `task_${issue.id}_${c.id}`,
      runId: b.run.id,
      factId: b.facts.find((f) => f.metricKey === issue.metricKey)?.id ?? `${b.run.id}:fact_${issue.metricKey}`,
      issueId: issue.id,
      sourceId: src.id,
      url: src.url,
      currentExcerpt: c.excerpt,
      status: "todo" as const,
      updatedAt: now,
    };

    if (!differs) {
      tasks.push({
        ...base,
        surface: "website",
        owner: "Content team",
        action: "add_definition",
        instruction: `Add the definition next to “${c.valueRaw}”: ${r.definition}`,
      });
    } else if (tierOf(c) === "T1_owned_web") {
      tasks.push({
        ...base,
        surface: "website",
        owner: "Content team",
        action: "update_value",
        instruction:
          r.verdict === "stale"
            ? `Change “${c.valueRaw}” to “${canonical}”, or move it into a dated / historical section`
            : `Change “${c.valueRaw}” to “${canonical}”`,
      });
    } else if (tierOf(c) === "T2_official_offsite") {
      tasks.push(
        POINT_IN_TIME.has(src.subtype)
          ? {
              ...base,
              surface: "brand_profile",
              owner: "Marketing / social",
              action: "mark_historical",
              instruction: `Point-in-time source: do not edit. Record “${c.valueRaw}” as historical${c.asOf ? ` (as of ${c.asOf})` : ""}.`,
            }
          : {
              ...base,
              surface: "brand_profile",
              owner: "Marketing / social",
              action: "update_value",
              instruction: `Update the profile field from “${c.valueRaw}” to “${canonical}”`,
            },
      );
    } else {
      tasks.push({
        ...base,
        surface: "third_party",
        owner: "PR / outreach",
        action: "request_correction",
        instruction: `Request a correction from “${c.valueRaw}” to “${canonical}”, publish a clarification, or ignore if low-authority`,
      });
    }
  }
  return tasks;
}
