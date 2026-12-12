"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { RunBundle } from "@/lib/model/types";
import { useCrawlPoller, useFactline } from "@/lib/store/factline-store";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataModeBadge, RunStatusBadge } from "./labels";
import { cn, formatDateTime } from "@/lib/utils";

const TABS = [
  { href: "", label: "Overview" },
  { href: "/crawl", label: "Crawl" },
  { href: "/issues", label: "Issues" },
  { href: "/visualizer", label: "Visualizer" },
];

/** Returns the bundle, or renders a loading / not-found state via the second value. */
export function useDomainBundle(domainId: string): [RunBundle | undefined, React.ReactNode] {
  const { bundle, state, runIdFor, loadBundle } = useFactline();
  const runId = runIdFor(domainId);
  const b = bundle(domainId);
  React.useEffect(() => {
    if (runId && !state.bundles[runId] && !state.bundleErrors[runId]) loadBundle(runId);
  }, [runId, state.bundles, state.bundleErrors, loadBundle]);
  if (b) return [b, null];
  if (runId && state.bundleErrors[runId])
    return [undefined, <LoadError key="e" message={state.bundleErrors[runId]} onRetry={() => loadBundle(runId)} />];
  if (state.domains === null || runId) return [undefined, <WorkspaceSkeleton key="s" />];
  return [
    undefined,
    <div key="nf" className="mx-auto max-w-6xl px-4 py-16 text-center md:px-8">
      <p className="text-sm text-muted-foreground">
        {state.domainsError ? `Could not load domains: ${state.domainsError}` : "This domain does not exist or has no runs yet."}
      </p>
      <Link href="/" className="mt-2 inline-block text-sm text-brand hover:underline">
        Back to domains
      </Link>
    </div>,
  ];
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 text-center md:px-8">
      <p className="text-sm text-danger">Could not load this run: {message}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function WorkspaceShell({ domainId, children }: { domainId: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [b, fallback] = useDomainBundle(domainId);
  useCrawlPoller(domainId, b?.run.id ?? null, b?.run.status);
  if (!b) return fallback;
  const base = `/domains/${domainId}`;
  const openIssues = b.issues.filter((i) => i.status === "open").length;

  return (
    <div>
      <div className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 pt-6 md:px-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-xl font-semibold tracking-tight">{b.domain.brandName}</h1>
            <span className="font-mono text-sm text-muted-foreground">{b.domain.hostname}</span>
            <DataModeBadge mode={b.run.dataMode} />
            <RunStatusBadge status={b.run.status} />
            <span className="text-xs text-muted-foreground">Run started {formatDateTime(b.run.startedAt)}</span>
            <div className="ml-auto flex items-center gap-2">
              <RunPicker domainId={domainId} current={b.run.id} />
              <RecrawlButton b={b} />
            </div>
          </div>
          <nav className="mt-4 -mb-px flex gap-4 overflow-x-auto text-sm">
            {TABS.map((t) => {
              const href = base + t.href;
              const active = t.href ? pathname.startsWith(href) : pathname === base;
              return (
                <Link
                  key={t.label}
                  href={href}
                  className={cn(
                    "flex items-center gap-1.5 border-b-2 border-transparent pb-2.5 whitespace-nowrap text-muted-foreground hover:text-foreground",
                    active && "border-brand text-foreground",
                  )}
                >
                  {t.label}
                  {t.label === "Issues" && openIssues > 0 && (
                    <span className="rounded-full bg-neutral-muted px-1.5 text-[11px] tabular-nums">{openIssues}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
      {b.run.dataMode === "sample" && <SampleBanner />}
      {b.run.dataMode === "snapshot" && <SnapshotBanner />}
      {!["complete", "failed"].includes(b.run.status) && <CrawlingBanner b={b} />}
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</div>
    </div>
  );
}

function RunPicker({ domainId, current }: { domainId: string; current: string }) {
  const { summary, selectRun } = useFactline();
  const runs = summary(domainId)?.runs ?? [];
  if (runs.length < 2) return null;
  return (
    <Select value={current} onValueChange={(v) => selectRun(domainId, v)}>
      <SelectTrigger className="h-8 w-auto gap-2 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {runs.map((r, i) => (
          <SelectItem key={r.id} value={r.id} className="text-xs">
            {formatDateTime(r.startedAt)} · {r.dataMode === "live" ? "live" : r.dataMode} · {r.status}
            {i === 0 ? " (latest)" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RecrawlButton({ b }: { b: RunBundle }) {
  const { startCrawl } = useFactline();
  const [busy, setBusy] = React.useState(false);
  const running = !["complete", "failed"].includes(b.run.status);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy || running}
      title="Start a new run. Earlier runs and their review history are kept."
      onClick={async () => {
        setBusy(true);
        try {
          await startCrawl(b.domain.hostname, b.domain.brandName, b.run.seedUrls ?? []);
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <RotateCcw /> Re-crawl
    </Button>
  );
}

function CrawlingBanner({ b }: { b: RunBundle }) {
  const r = b.run;
  const pct = r.pagesIncluded ? Math.round(((r.pagesProcessed + r.pagesFailed) / r.pagesIncluded) * 100) : 0;
  const label: Record<string, string> = {
    queued: "Queued",
    discovering: "Reading robots.txt and sitemaps",
    crawling: `Fetching and extracting · ${r.pagesProcessed + r.pagesFailed} of ${r.pagesIncluded} pages`,
    extracting: "Extracting claims",
    analyzing: "Comparing claims and flagging issues",
  };
  return (
    <div className="border-b border-info/20 bg-info-muted">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2 text-xs text-info md:px-8">
        <LoaderCircle className="size-3.5 animate-spin" />
        <span>{label[r.status] ?? r.status}</span>
        {r.status === "crawling" && <Progress value={pct} className="h-1 w-40" />}
        <span className="text-muted-foreground">Keep this tab open to continue. Closing it pauses the crawl; it resumes when reopened.</span>
      </div>
    </div>
  );
}

function SnapshotBanner() {
  return (
    <div className="border-b border-info/20 bg-info-muted">
      <div className="mx-auto flex max-w-7xl items-start gap-2 px-4 py-2 text-xs text-info md:px-8">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
        <p>
          <strong className="font-medium">Recorded snapshot.</strong> A real crawl of this site saved earlier and replayed
          here. Pages may have changed since the observed dates shown.
        </p>
      </div>
    </div>
  );
}

function SampleBanner() {
  return (
    <div className="border-b border-warn/20 bg-warn-muted">
      <div className="mx-auto flex max-w-7xl items-start gap-2 px-4 py-2 text-xs text-warn md:px-8">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
        <p>
          <strong className="font-medium">Sample data.</strong> Hand-built from the exercise brief and public BrightEdge
          pages, not produced by the crawler. Excerpts have not been checked against fetched page text. Off-site and
          third-party items are mocked for illustration.
        </p>
      </div>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 md:px-8">
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-5 w-96" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}
