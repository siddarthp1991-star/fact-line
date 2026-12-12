"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Lock, Quote, X } from "lucide-react";
import type { Claim, Issue, IssueSection, RunBundle, UpdateTaskStatus, ValueQualifier, Verdict } from "@/lib/model/types";
import { METRIC_BY_KEY, metricLabel } from "@/lib/model/metrics";
import { SEVERITY_ORDER } from "@/lib/pipeline/analyze";
import { useFactline } from "@/lib/store/factline-store";
import {
  displayValue,
  isBlocked,
  unresolvedOnSite,
  validateResolution,
  VERDICTS,
  type ResolutionInput,
} from "@/lib/review/review";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Confidence,
  formatAsOf,
  ISSUE_TYPE,
  IssueStatusBadge,
  IssueTypeBadge,
  MockedBadge,
  SECTION,
  SeverityBadge,
  TASK_STATUS,
  TemporalBadge,
  TierBadge,
} from "../labels";
import { VerifiedFlag } from "../evidence-drawer";
import { useDomainBundle } from "../workspace-shell";
import { RunFailed } from "./crawl-view";
import { cn, formatDateTime, shortUrl } from "@/lib/utils";

const SECTIONS: IssueSection[] = ["on_site", "official_offsite", "third_party"];
const STATUS_ORDER = { open: 0, pending_approval: 1, approved: 2, dismissed: 3 };

export function IssuesView({
  domainId,
  typeFilter,
  metricFilter,
}: {
  domainId: string;
  typeFilter?: string;
  metricFilter?: string;
}) {
  const [b, fallback] = useDomainBundle(domainId);
  if (!b) return fallback;
  if (b.run.status === "failed") return <RunFailed b={b} />;

  const filtered = b.issues.filter(
    (i) =>
      (!typeFilter || i.type === typeFilter) &&
      (!metricFilter || i.metricKey === metricFilter || i.claimIds.some((id) => b.claims.find((c) => c.id === id)?.metricKey === metricFilter)),
  );
  const filterLabel = typeFilter
    ? ISSUE_TYPE[typeFilter as keyof typeof ISSUE_TYPE]?.label ?? typeFilter
    : metricFilter
      ? metricLabel(metricFilter)
      : null;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          The system flags differences and describes them. It does not choose a value. For each issue, read the evidence,
          pick a verdict, and propose the canonical value. Approval turns it into a fact and lists every page to update.
        </p>
        {filterLabel && (
          <Link
            href={`/domains/${domainId}/issues`}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs hover:bg-accent"
          >
            Filtered: {filterLabel} <X className="size-3" />
          </Link>
        )}
      </div>

      {SECTIONS.map((section) => {
        const items = filtered
          .filter((i) => i.section === section)
          .sort(
            (x, y) =>
              STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity],
          );
        const meta = SECTION[section];
        return (
          <section key={section} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
              <h2 className="text-sm font-medium">{meta.label}</h2>
              <span className="text-xs text-muted-foreground">{meta.sub}</span>
              {meta.placeholder ? <MockedBadge /> : b.run.dataMode === "live" && <Badge variant="ok">Live</Badge>}
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{items.length}</span>
            </div>
            {meta.placeholder && (
              <p className="text-xs text-muted-foreground">
                Placeholder: these sources are not crawled in the prototype. Values were entered by hand to show how
                off-site claims are compared against the website value, not pairwise.
              </p>
            )}
            {items.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                {filterLabel ? "No issues match this filter." : "No issues in this section."}
              </p>
            ) : (
              items.map((i) => <IssueCard key={i.id} b={b} issue={i} />)
            )}
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

function IssueCard({ b, issue }: { b: RunBundle; issue: Issue }) {
  const [open, setOpen] = React.useState(issue.status !== "approved");
  const claims = issue.claimIds.map((id) => b.claims.find((c) => c.id === id)).filter(Boolean) as Claim[];
  const blocked = isBlocked(b, issue);
  const metric = METRIC_BY_KEY[issue.metricKey];
  const numeric = metric?.unit === "count" || metric?.unit === "year";
  const [form, setForm] = React.useState<ResolutionInput>(() => emptyForm(issue));
  const [editing, setEditing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const showForm = !blocked && (issue.status === "open" || editing);

  const pickValue = (c: Claim) => {
    setForm((f) => ({
      ...f,
      value: c.valueNum !== null && numeric ? String(c.valueNum) : (c.valueText ?? c.valueRaw),
      qualifier: c.qualifier,
      asOf: f.asOf || c.asOf || "",
    }));
    setError(null);
  };
  const review: ReviewState = { form, setForm, editing, setEditing, error, setError, showForm, pickValue };

  return (
    <Card id={issue.id} className={cn("scroll-mt-6", issue.status === "approved" && "opacity-90")}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left cursor-pointer"
        aria-expanded={open}
      >
        {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
        <IssueTypeBadge type={issue.type} />
        <SeverityBadge severity={issue.severity} />
        <span className="min-w-0 flex-1 font-medium">{issue.title}</span>
        {blocked && (
          <Badge variant="muted">
            <Lock /> Blocked: resolve on-site first
          </Badge>
        )}
        <IssueStatusBadge status={issue.status} />
      </button>

      {open && (
        <div className="space-y-5 border-t border-border px-4 py-4">
          <div className="rounded-md border border-border bg-muted/50 p-3">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Why the system flagged this
              <span className="normal-case tracking-normal font-normal">· a description, not a recommendation</span>
            </div>
            <p className="text-sm leading-relaxed">{issue.reason}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              {ISSUE_TYPE[issue.type].help} Metric: <span className="text-foreground">{metric?.label ?? issue.metricKey}</span>
              {metric && ` — ${metric.definition}`}
            </p>
          </div>

          <PickValueCtx.Provider value={showForm ? pickValue : null}>
            <EvidenceGrid b={b} issue={issue} claims={claims} />
          </PickValueCtx.Provider>

          {blocked ? <BlockedNotice b={b} issue={issue} /> : <ReviewPanel b={b} issue={issue} claims={claims} review={review} />}

          <Tasks b={b} issue={issue} />
          <AuditTrail b={b} issue={issue} />
        </div>
      )}
    </Card>
  );
}

function EvidenceGrid({ b, issue, claims }: { b: RunBundle; issue: Issue; claims: Claim[] }) {
  return (
    <div>
      <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Evidence ({claims.length} claims)
      </div>
      <div className={cn("grid gap-3", claims.length >= 3 ? "md:grid-cols-2 xl:grid-cols-3" : "md:grid-cols-2")}>
        {claims.map((c) => (
          <EvidenceCard key={c.id} b={b} claim={c} issue={issue} />
        ))}
      </div>
    </div>
  );
}

/** Lets an evidence card push its value into the review form of the same issue. */
const PickValueCtx = React.createContext<((c: Claim) => void) | null>(null);

interface ReviewState {
  form: ResolutionInput;
  setForm: React.Dispatch<React.SetStateAction<ResolutionInput>>;
  editing: boolean;
  setEditing: (v: boolean) => void;
  error: string | null;
  setError: (v: string | null) => void;
  showForm: boolean;
  pickValue: (c: Claim) => void;
}

function EvidenceCard({ b, claim, issue }: { b: RunBundle; claim: Claim; issue: Issue }) {
  const { openDrawer } = useFactline();
  const pickValue = React.useContext(PickValueCtx);
  const s = b.sources.find((x) => x.id === claim.sourceId)!;
  const otherMetric = claim.metricKey !== issue.metricKey;

  return (
    <div className="flex flex-col rounded-md border border-border bg-background p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <TierBadge tier={s.tier} />
        {s.fetchStatus === "mocked" && <MockedBadge />}
        {claim.temporalState !== "current" && <TemporalBadge state={claim.temporalState} />}
      </div>
      <div className="mt-2.5 flex items-baseline gap-2">
        <span className="text-lg font-semibold tabular-nums tracking-tight">{claim.valueRaw}</span>
        <span className="text-xs text-muted-foreground">
          {metricLabel(claim.metricKey)}
          {claim.scopeTerms.length > 0 && ` · ${claim.scopeTerms.join(", ")}`}
        </span>
      </div>
      <blockquote className="mt-2 flex gap-2 text-sm leading-relaxed text-muted-foreground">
        <Quote className="mt-1 size-3 shrink-0" />
        <span>{claim.excerpt}</span>
      </blockquote>
      <dl className="mt-3 space-y-1 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Page</dt>
          <dd className="min-w-0 truncate text-right" title={s.url}>
            {s.title}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">URL</dt>
          <dd className="min-w-0 truncate text-right font-mono">{shortUrl(s.url)}</dd>
        </div>
        {claim.sectionHeading && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Section</dt>
            <dd className="text-right">{claim.sectionHeading}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">As of</dt>
          <dd className="text-right">{formatAsOf(claim.asOf, claim.asOfBasis)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Confidence</dt>
          <dd>
            <Confidence value={claim.extractionConfidence} />
          </dd>
        </div>
      </dl>
      <div className="mt-2">
        <VerifiedFlag claim={claim} mode={b.run.dataMode} />
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Button variant="outline" size="sm" onClick={() => openDrawer({ kind: "claim", domainId: b.domain.id, id: claim.id })}>
          Open evidence
        </Button>
        {pickValue && !otherMetric && (
          <Button variant="ghost" size="sm" onClick={() => pickValue(claim)}>
            Use this value
          </Button>
        )}
      </div>
    </div>
  );
}

function BlockedNotice({ b, issue }: { b: RunBundle; issue: Issue }) {
  const blockers = unresolvedOnSite(b, issue.metricKey);
  return (
    <div className="flex items-start gap-3 rounded-md border border-border bg-muted/50 p-3 text-sm">
      <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div>
        <p>
          <span className="font-medium">Blocked: resolve on-site first.</span>{" "}
          <span className="text-muted-foreground">
            Off-site sources are compared against the website’s canonical value. The website still has an unresolved
            issue for {metricLabel(issue.metricKey).toLowerCase()}.
          </span>
        </p>
        <ul className="mt-2 space-y-1">
          {blockers.map((x) => (
            <li key={x.id}>
              <a href={`#${x.id}`} className="text-brand hover:underline">
                {x.title}
              </a>{" "}
              <span className="text-xs text-muted-foreground">· {x.status === "pending_approval" ? "awaiting approval" : "open"}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function emptyForm(issue: Issue): ResolutionInput {
  const r = issue.resolution;
  if (!r) return { verdict: "" as Verdict, value: "", qualifier: "exact", definition: "", asOf: "", note: "" };
  return {
    verdict: r.verdict,
    value: r.canonicalValueNum !== null ? String(r.canonicalValueNum) : r.canonicalValueText ?? "",
    qualifier: r.canonicalQualifier,
    definition: r.definition ?? "",
    asOf: r.asOf ?? "",
    note: r.note ?? "",
  };
}

function ReviewPanel({
  b,
  issue,
  claims,
  review,
}: {
  b: RunBundle;
  issue: Issue;
  claims: Claim[];
  review: ReviewState;
}) {
  const { propose, approve, reopen } = useFactline();
  const { form, setForm, editing, setEditing, error, setError, showForm, pickValue } = review;
  const metric = METRIC_BY_KEY[issue.metricKey];
  const numeric = metric?.unit === "count" || metric?.unit === "year";
  const canonicalSite =
    issue.section !== "on_site" ? b.facts.find((f) => f.metricKey === issue.metricKey && f.status === "canonical") : undefined;

  const set = <K extends keyof ResolutionInput>(k: K, v: ResolutionInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };

  const r = issue.resolution;

  function submit() {
    const err = validateResolution(form);
    if (!form.verdict) return setError("Pick a verdict.");
    if (err) return setError(err);
    propose(b.domain.id, issue.id, form);
    setEditing(false);
  }

  return (
    <div className="rounded-md border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Your decision</div>
        {canonicalSite && (
          <span className="text-xs text-muted-foreground">
            Website canonical value:{" "}
            <span className="text-foreground">{displayValue(canonicalSite.valueNum, canonicalSite.valueText, canonicalSite.qualifier)}</span>
          </span>
        )}
      </div>

      {r && !showForm && (
        <div className="space-y-3 p-3">
          <ResolutionSummary issue={issue} />
          <div className="flex flex-wrap gap-2">
            {issue.status === "pending_approval" && (
              <Button variant="brand" size="sm" onClick={() => approve(b.domain.id, issue.id)}>
                Approve as Brand Manager
              </Button>
            )}
            {issue.status === "pending_approval" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setForm(emptyForm(issue));
                  setEditing(true);
                }}
              >
                Edit proposal
              </Button>
            )}
            {issue.status === "approved" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setForm(emptyForm(issue));
                  reopen(b.domain.id, issue.id);
                }}
              >
                Reopen
              </Button>
            )}
          </div>
          {issue.status === "pending_approval" && (
            <p className="text-xs text-muted-foreground">
              In the prototype the same person proposes and approves. In production, approval belongs to the Brand Manager.
            </p>
          )}
        </div>
      )}

      {showForm && (
        <>
          <div className="space-y-4 p-3">
            {issue.status === "open" && r?.verdict === "unresolved" && (
              <p className="rounded-md bg-neutral-muted p-2 text-xs text-muted-foreground">
                Marked unresolved by {r.proposedBy} on {formatDateTime(r.proposedAt)}: “{r.note}”
              </p>
            )}
            <div>
              <Label className="mb-2 block text-xs">Verdict</Label>
              <div className="flex flex-wrap gap-1.5" role="radiogroup">
                {VERDICTS.map((v) => (
                  <button
                    key={v.value}
                    role="radio"
                    aria-checked={form.verdict === v.value}
                    onClick={() => set("verdict", v.value)}
                    className={cn(
                      "rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer",
                      form.verdict === v.value && "border-brand bg-brand-muted text-brand",
                    )}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 min-h-4 text-xs text-muted-foreground">
                {VERDICTS.find((v) => v.value === form.verdict)?.help ?? "Duplicate · compatible · conflicting · stale · unresolved"}
              </p>
            </div>

            {form.verdict && form.verdict !== "unresolved" && (
              <div className="grid gap-3 md:grid-cols-[1fr_140px_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor={`${issue.id}-v`} className="text-xs">
                    Canonical value {form.verdict === "compatible" && <span className="text-muted-foreground">(optional)</span>}
                  </Label>
                  <Input
                    id={`${issue.id}-v`}
                    value={form.value}
                    inputMode={numeric ? "numeric" : "text"}
                    placeholder={numeric ? "e.g. 8500" : "e.g. Founder and Executive Chairman"}
                    onChange={(e) => set("value", e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">Type it, or use “Use this value” on a claim below.</p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Qualifier</Label>
                  <Select value={form.qualifier} onValueChange={(v) => set("qualifier", v as ValueQualifier)} disabled={!numeric}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="exact">Exact</SelectItem>
                      <SelectItem value="over">Over (N+)</SelectItem>
                      <SelectItem value="approx">Approx.</SelectItem>
                      <SelectItem value="under">Under</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${issue.id}-a`} className="text-xs">
                    As of
                  </Label>
                  <Input
                    id={`${issue.id}-a`}
                    value={form.asOf}
                    placeholder="e.g. 2026-12"
                    onChange={(e) => set("asOf", e.target.value)}
                  />
                </div>
              </div>
            )}

            {form.verdict && form.verdict !== "unresolved" && (
              <div className="space-y-1.5">
                <Label htmlFor={`${issue.id}-d`} className="text-xs">
                  Definition{" "}
                  {form.verdict === "compatible" ? (
                    <span className="text-muted-foreground">(required: how do the statements relate?)</span>
                  ) : (
                    <span className="text-muted-foreground">(optional)</span>
                  )}
                </Label>
                <Textarea
                  id={`${issue.id}-d`}
                  rows={2}
                  value={form.definition}
                  placeholder={
                    issue.type === "scope_difference"
                      ? "e.g. Customers = all paying accounts incl. agency-managed; direct customers = contracted with BrightEdge"
                      : metric?.definition
                  }
                  onChange={(e) => set("definition", e.target.value)}
                />
              </div>
            )}

            {form.verdict && (
              <div className="space-y-1.5">
                <Label htmlFor={`${issue.id}-n`} className="text-xs">
                  Note {form.verdict === "unresolved" ? <span className="text-muted-foreground">(required: what is missing?)</span> : <span className="text-muted-foreground">(optional)</span>}
                </Label>
                <Textarea id={`${issue.id}-n`} rows={2} value={form.note} onChange={(e) => set("note", e.target.value)} />
              </div>
            )}

            {error && <p className="text-xs text-danger">{error}</p>}

            <div className="flex flex-wrap gap-2">
              <Button variant="brand" size="sm" onClick={submit} disabled={!form.verdict}>
                {form.verdict === "unresolved" ? "Save as unresolved" : editing ? "Update proposal" : "Propose"}
              </Button>
              {editing && (
                <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
          <PickFromClaims claims={claims} issue={issue} onPick={pickValue} />
        </>
      )}
    </div>
  );
}

/** Quick picks: the distinct values seen in the evidence (a user action, not a system suggestion). */
function PickFromClaims({ claims, issue, onPick }: { claims: Claim[]; issue: Issue; onPick: (c: Claim) => void }) {
  const seen = new Set<string>();
  const options = claims.filter((c) => {
    if (c.metricKey !== issue.metricKey || seen.has(c.valueRaw)) return false;
    seen.add(c.valueRaw);
    return true;
  });
  if (!options.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2 text-xs text-muted-foreground">
      Values in the evidence:
      {options.map((c) => (
        <button
          key={c.id}
          onClick={() => onPick(c)}
          className="rounded-full border border-border px-2 py-0.5 tabular-nums text-foreground hover:bg-accent cursor-pointer"
        >
          {c.valueRaw}
        </button>
      ))}
    </div>
  );
}

function ResolutionSummary({ issue }: { issue: Issue }) {
  const r = issue.resolution!;
  const hasValue = r.canonicalValueNum !== null || r.canonicalValueText !== null;
  return (
    <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[120px_1fr]">
      <dt className="text-muted-foreground">Verdict</dt>
      <dd className="capitalize">{r.verdict}</dd>
      {hasValue && (
        <>
          <dt className="text-muted-foreground">Canonical value</dt>
          <dd className="font-medium tabular-nums">{displayValue(r.canonicalValueNum, r.canonicalValueText, r.canonicalQualifier)}</dd>
        </>
      )}
      {r.definition && (
        <>
          <dt className="text-muted-foreground">Definition</dt>
          <dd>{r.definition}</dd>
        </>
      )}
      {r.asOf && (
        <>
          <dt className="text-muted-foreground">As of</dt>
          <dd>{formatAsOf(r.asOf)}</dd>
        </>
      )}
      {r.note && (
        <>
          <dt className="text-muted-foreground">Note</dt>
          <dd>{r.note}</dd>
        </>
      )}
      <dt className="text-muted-foreground">Proposed</dt>
      <dd className="text-muted-foreground">
        {r.proposedBy} · {formatDateTime(r.proposedAt)}
      </dd>
      {r.approvedAt && (
        <>
          <dt className="text-muted-foreground">Approved</dt>
          <dd className="text-muted-foreground">
            {r.approvedBy} · {formatDateTime(r.approvedAt)}
          </dd>
        </>
      )}
    </dl>
  );
}

function Tasks({ b, issue }: { b: RunBundle; issue: Issue }) {
  const { setTask } = useFactline();
  const tasks = b.tasks.filter((t) => t.issueId === issue.id);
  if (issue.status !== "approved" && !tasks.length) return null;
  return (
    <div>
      <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Where to update ({tasks.length})
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">Every crawled source already matches the approved value.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {tasks.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 p-3 md:flex-row md:items-center">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="muted">{t.owner}</Badge>
                  <span className="font-mono text-muted-foreground">{shortUrl(t.url)}</span>
                </div>
                <p className="text-sm">{t.instruction}</p>
                <p className="truncate text-xs text-muted-foreground">Currently: “{t.currentExcerpt}”</p>
              </div>
              <Select value={t.status} onValueChange={(v) => setTask(b.domain.id, t.id, v as UpdateTaskStatus)}>
                <SelectTrigger className="h-8 w-full text-xs md:w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todo">{TASK_STATUS.todo}</SelectItem>
                  <SelectItem value="done">{TASK_STATUS.done}</SelectItem>
                  <SelectItem value="verified" disabled>
                    {TASK_STATUS.verified} (set by recrawl)
                  </SelectItem>
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AuditTrail({ b, issue }: { b: RunBundle; issue: Issue }) {
  const entries = b.decisions.filter((d) => d.issueId === issue.id);
  return (
    <details className="group">
      <summary className="cursor-pointer list-none text-[11px] font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground">
        <span className="inline-flex items-center gap-1">
          <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
          Audit trail ({entries.length})
        </span>
      </summary>
      <ol className="mt-2 space-y-2 border-l border-border pl-4">
        {entries.map((d) => (
          <li key={d.id} className="relative text-sm">
            <span
              className={cn(
                "absolute top-1.5 -left-[19.5px] size-2 rounded-full",
                d.actorKind === "system" ? "bg-muted-foreground" : "bg-brand",
              )}
            />
            <span className="text-muted-foreground">{formatDateTime(d.createdAt)} · </span>
            <span className={d.actorKind === "system" ? "text-muted-foreground" : ""}>
              {d.actorKind === "system" ? "System" : d.actor}
            </span>
            <span className="text-muted-foreground"> — </span>
            {d.summary}
          </li>
        ))}
      </ol>
    </details>
  );
}
