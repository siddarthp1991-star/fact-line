import type {
  AsOfBasis,
  CrawlRun,
  FactStatus,
  FetchStatus,
  IssueSection,
  IssueStatus,
  IssueType,
  RunStatus,
  Severity,
  SourceTier,
  TemporalState,
  UpdateTaskStatus,
} from "@/lib/model/types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Variant = "default" | "brand" | "ok" | "warn" | "danger" | "info" | "muted";

export const TIER: Record<SourceTier, { label: string; short: string; variant: Variant; color: string }> = {
  T1_owned_web: { label: "Owned web", short: "T1", variant: "brand", color: "var(--brand)" },
  T2_official_offsite: { label: "Official off-site", short: "T2", variant: "info", color: "var(--info)" },
  T3_third_party: { label: "Third-party", short: "T3", variant: "muted", color: "var(--muted-foreground)" },
};

export function TierBadge({ tier, className }: { tier: SourceTier; className?: string }) {
  const t = TIER[tier];
  return (
    <Badge variant={t.variant} className={className}>
      {t.short} · {t.label}
    </Badge>
  );
}

export const ISSUE_TYPE: Record<IssueType, { label: string; variant: Variant; help: string }> = {
  value_conflict: {
    label: "Value conflict",
    variant: "danger",
    help: "Same metric, same scope, different values with nothing to explain the gap.",
  },
  scope_difference: {
    label: "Scope difference",
    variant: "info",
    help: "Related metrics with different qualifiers. Both may be true but need a definition.",
  },
  time_difference: {
    label: "Time difference",
    variant: "warn",
    help: "Values likely come from different points in time.",
  },
  possibly_stale: {
    label: "Possibly stale",
    variant: "warn",
    help: "Presented as current but nothing on the page confirms it is.",
  },
  unresolved: { label: "Unclassified", variant: "muted", help: "The system could not classify the difference." },
};

export function IssueTypeBadge({ type }: { type: IssueType }) {
  return <Badge variant={ISSUE_TYPE[type].variant}>{ISSUE_TYPE[type].label}</Badge>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const v: Record<Severity, Variant> = { high: "danger", medium: "warn", low: "muted" };
  return (
    <Badge variant="muted" className="gap-1.5">
      <span
        className={cn("size-1.5 rounded-full", {
          "bg-danger": v[severity] === "danger",
          "bg-warn": v[severity] === "warn",
          "bg-muted-foreground": v[severity] === "muted",
        })}
      />
      {severity[0].toUpperCase() + severity.slice(1)}
    </Badge>
  );
}

export const ISSUE_STATUS: Record<IssueStatus, { label: string; variant: Variant }> = {
  open: { label: "Open", variant: "default" },
  pending_approval: { label: "Proposed – awaiting Brand Manager", variant: "brand" },
  approved: { label: "Approved", variant: "ok" },
  dismissed: { label: "Dismissed", variant: "muted" },
};

export function IssueStatusBadge({ status }: { status: IssueStatus }) {
  return <Badge variant={ISSUE_STATUS[status].variant}>{ISSUE_STATUS[status].label}</Badge>;
}

export const FACT_STATUS: Record<FactStatus, { label: string; variant: Variant; color: string }> = {
  canonical: { label: "Canonical", variant: "ok", color: "var(--ok)" },
  proposed: { label: "Proposed", variant: "brand", color: "var(--brand)" },
  single_source: { label: "Single source (unreviewed)", variant: "default", color: "var(--muted-foreground)" },
  disputed: { label: "Disputed", variant: "danger", color: "var(--danger)" },
  not_found: { label: "Not found", variant: "muted", color: "#4a4c52" },
};

export function FactStatusBadge({ status }: { status: FactStatus }) {
  return <Badge variant={FACT_STATUS[status].variant}>{FACT_STATUS[status].label}</Badge>;
}

export function FetchStatusBadge({ status }: { status: FetchStatus }) {
  const map: Record<FetchStatus, { label: string; variant: Variant }> = {
    pending: { label: "Queued", variant: "info" },
    fetched: { label: "Included", variant: "ok" },
    skipped: { label: "Skipped", variant: "muted" },
    failed: { label: "Failed", variant: "danger" },
    mocked: { label: "Mocked", variant: "warn" },
  };
  return <Badge variant={map[status].variant}>{map[status].label}</Badge>;
}

export function TemporalBadge({ state }: { state: TemporalState }) {
  if (state === "current") return <Badge variant="muted">Current</Badge>;
  if (state === "historical") return <Badge variant="muted">Historical</Badge>;
  return <Badge variant="warn">Possibly stale</Badge>;
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  if (status === "complete") return <Badge variant="ok">Complete</Badge>;
  if (status === "failed") return <Badge variant="danger">Failed</Badge>;
  return <Badge variant="info">{status[0].toUpperCase() + status.slice(1)}…</Badge>;
}

export function DataModeBadge({ mode }: { mode: CrawlRun["dataMode"] }) {
  if (mode === "sample") return <Badge variant="warn">Sample data</Badge>;
  if (mode === "snapshot") return <Badge variant="info">Recorded snapshot</Badge>;
  return <Badge variant="ok">Live crawl</Badge>;
}

export function MockedBadge() {
  return <Badge variant="warn">Mocked · illustrative</Badge>;
}

export const SECTION: Record<IssueSection, { label: string; sub: string; placeholder: boolean }> = {
  on_site: { label: "On-site", sub: "Website vs itself", placeholder: false },
  official_offsite: {
    label: "Official off-site",
    sub: "Brand profiles, press releases, filings, exec interviews — compared against the website value",
    placeholder: true,
  },
  third_party: {
    label: "Third-party",
    sub: "News, analysts, reviews, community — compared against the website value",
    placeholder: true,
  },
};

export const TASK_STATUS: Record<UpdateTaskStatus, string> = {
  todo: "To do",
  done: "Done",
  verified: "Verified on recrawl",
};

/** As-of strings can be partial ("2007", "2026-12"). Never pad them into full dates. */
export function formatAsOf(asOf: string | null, basis?: AsOfBasis): string {
  if (!asOf) return "Undated";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = asOf.match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
  let out = asOf;
  if (m) {
    const [, y, mo, d] = m;
    out = d ? `${Number(d)} ${months[Number(mo) - 1]} ${y}` : mo ? `${months[Number(mo) - 1]} ${y}` : y;
  }
  return basis === "inferred" ? `${out} (inferred)` : out;
}

export function Confidence({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
      <span className="relative h-1 w-10 overflow-hidden rounded-full bg-neutral-muted">
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", pct >= 85 ? "bg-ok" : pct >= 70 ? "bg-warn" : "bg-danger")}
          style={{ width: `${pct}%` }}
        />
      </span>
      {pct}%
    </span>
  );
}
