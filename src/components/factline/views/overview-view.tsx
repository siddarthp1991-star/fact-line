"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { IssueType, RunBundle } from "@/lib/model/types";
import { FAMILY_LABEL, METRIC_BY_KEY, metricLabel } from "@/lib/model/metrics";
import { useFactline } from "@/lib/store/factline-store";
import { displayValue } from "@/lib/review/review";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FactStatusBadge, formatAsOf, ISSUE_TYPE, TASK_STATUS } from "../labels";
import { SectionHeading } from "../page-header";
import { useDomainBundle } from "../workspace-shell";
import { RunFailed } from "./crawl-view";
import { cn, shortUrl } from "@/lib/utils";

export function OverviewView({ domainId }: { domainId: string }) {
  const [b, fallback] = useDomainBundle(domainId);
  if (!b) return fallback;
  if (b.run.status === "failed") return <RunFailed b={b} />;
  return (
    <div className="space-y-8">
      <Scorecard b={b} />
      <FactSheet b={b} />
      <TaskSummary b={b} />
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  href,
  children,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  href?: string;
  children?: React.ReactNode;
  tone?: "danger" | "warn" | "ok";
}) {
  const body = (
    <Card className={cn("h-full p-4 transition-colors", href && "hover:border-[#34353b] hover:bg-accent/30")}>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {label}
        {href && <ChevronRight className="size-3.5" />}
      </div>
      <div
        className={cn("mt-2 text-2xl font-semibold tabular-nums tracking-tight", {
          "text-danger": tone === "danger",
          "text-warn": tone === "warn",
          "text-ok": tone === "ok",
        })}
      >
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
      {children}
    </Card>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

function Scorecard({ b }: { b: RunBundle }) {
  const base = `/domains/${b.domain.id}`;
  const facts = b.claims.filter((c) => c.claimType === "fact");
  const metrics = new Set(facts.map((c) => c.metricKey));
  const open = b.issues.filter((i) => i.status === "open");
  const pending = b.issues.filter((i) => i.status === "pending_approval");
  const approved = b.issues.filter((i) => i.status === "approved");
  const stale = b.claims.filter((c) => c.temporalState === "possibly_stale");
  const pct = b.issues.length ? Math.round((approved.length / b.issues.length) * 100) : 0;
  const verified = b.claims.filter((c) => c.excerptVerified).length;

  const byType = (Object.keys(ISSUE_TYPE) as IssueType[])
    .map((t) => ({ t, n: open.filter((i) => i.type === t).length }))
    .filter((x) => x.n > 0);

  return (
    <section>
      <SectionHeading title="Scorecard" sub="Click a card to see the underlying claims or issues." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi
          label="Claims"
          value={b.claims.length}
          href={`${base}/visualizer`}
          sub={
            b.run.dataMode === "sample"
              ? `${b.claims.filter((c) => c.claimType === "opinion").length} opinion · excerpts unverified (sample)`
              : `${verified} verified · ${b.run.claimsRejected} rejected`
          }
        />
        <Kpi label="Metrics covered" value={metrics.size} sub={`from ${b.run.pagesIncluded} crawled pages`} href={`${base}/visualizer`} />
        <Kpi label="Open issues" value={open.length} tone={open.length ? "danger" : "ok"} href={`${base}/issues`}>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {byType.map(({ t, n }) => (
              <Link key={t} href={`${base}/issues?type=${t}`} className="text-[11px] text-muted-foreground hover:text-foreground">
                {ISSUE_TYPE[t].label} <span className="tabular-nums text-foreground">{n}</span>
              </Link>
            ))}
            {pending.length > 0 && (
              <span className="text-[11px] text-brand">
                Awaiting approval <span className="tabular-nums">{pending.length}</span>
              </span>
            )}
          </div>
        </Kpi>
        <Kpi
          label="Possibly stale"
          value={stale.length}
          tone={stale.length ? "warn" : undefined}
          sub="claims presented as current with nothing confirming it"
          href={`${base}/issues?type=possibly_stale`}
        />
        <Kpi label="Resolved" value={`${pct}%`} sub={`${approved.length} of ${b.issues.length} issues approved`} href={`${base}/issues`}>
          <Progress value={pct} className="mt-3 h-1" />
        </Kpi>
      </div>
    </section>
  );
}

function FactSheet({ b }: { b: RunBundle }) {
  const { openDrawer } = useFactline();
  const base = `/domains/${b.domain.id}`;
  const order = Object.keys(FAMILY_LABEL);
  const rows = [...b.facts].sort((x, y) => {
    const fx = order.indexOf(METRIC_BY_KEY[x.metricKey]?.family ?? "");
    const fy = order.indexOf(METRIC_BY_KEY[y.metricKey]?.family ?? "");
    return fx - fy || (x.status === "not_found" ? 1 : 0) - (y.status === "not_found" ? 1 : 0);
  });

  return (
    <section>
      <SectionHeading
        title="Brand fact sheet"
        sub="One row per metric. A value becomes canonical only after a person approves it."
      />
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Fact</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>As of</TableHead>
              <TableHead className="text-right">Claims</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((f) => {
              const metric = METRIC_BY_KEY[f.metricKey];
              const claimCount = b.claims.filter((c) => c.metricKey === f.metricKey).length;
              const allHistorical =
                claimCount > 0 && b.claims.filter((c) => c.metricKey === f.metricKey).every((c) => c.temporalState === "historical");
              return (
                <TableRow key={f.id}>
                  <TableCell>
                    <div className="font-medium">{metricLabel(f.metricKey)}</div>
                    <div className="text-xs text-muted-foreground">{metric ? FAMILY_LABEL[metric.family] : ""}</div>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    {f.status === "disputed" ? (
                      <Link
                        href={`${base}/issues?metric=${f.metricKey}`}
                        className="inline-flex items-center gap-1 text-danger hover:underline"
                      >
                        {f.competingValues.length} values · triage <ChevronRight className="size-3.5" />
                      </Link>
                    ) : f.status === "not_found" ? (
                      <span className="text-muted-foreground">Not stated on crawled pages</span>
                    ) : (
                      <span className="tabular-nums">
                        {displayValue(f.valueNum, f.valueText, f.qualifier)}
                        {f.status === "canonical" && f.supersededClaimIds.length > 0 && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            {f.supersededClaimIds.length} superseded
                          </span>
                        )}
                      </span>
                    )}
                    {f.status === "disputed" && (
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {f.competingValues.map((v) => v.valueRaw).join(" · ")}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <FactStatusBadge status={f.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {allHistorical ? "Historical" : f.status === "not_found" ? "—" : formatAsOf(f.asOf)}
                  </TableCell>
                  <TableCell className="text-right">
                    {claimCount ? (
                      <button
                        className="tabular-nums text-brand hover:underline cursor-pointer"
                        onClick={() => openDrawer({ kind: "metric", domainId: b.domain.id, id: f.metricKey })}
                      >
                        {claimCount}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}

function TaskSummary({ b }: { b: RunBundle }) {
  const base = `/domains/${b.domain.id}`;
  const counts = { todo: 0, done: 0, verified: 0 };
  for (const t of b.tasks) counts[t.status]++;
  return (
    <section>
      <SectionHeading
        title="Where to update"
        sub="Created when a resolution is approved: every place that states a value other than the canonical one."
        right={
          <div className="flex gap-3 text-xs text-muted-foreground">
            {(Object.keys(counts) as (keyof typeof counts)[]).map((k) => (
              <span key={k}>
                {TASK_STATUS[k]} <span className="tabular-nums text-foreground">{counts[k]}</span>
              </span>
            ))}
          </div>
        }
      />
      <Card className="overflow-hidden">
        {b.tasks.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">
            No update tasks yet. Approve a resolution in{" "}
            <Link href={`${base}/issues`} className="text-brand hover:underline">
              Issues
            </Link>{" "}
            to generate them.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Owner</TableHead>
                <TableHead>Page</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {b.tasks.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{t.owner}</TableCell>
                  <TableCell className="max-w-[220px] truncate font-mono text-xs">{shortUrl(t.url)}</TableCell>
                  <TableCell>
                    <Link href={`${base}/issues#${t.issueId}`} className="hover:underline">
                      {t.instruction}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{TASK_STATUS[t.status]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </section>
  );
}
