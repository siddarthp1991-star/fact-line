"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, TriangleAlert } from "lucide-react";
import type { FetchStatus, RunBundle } from "@/lib/model/types";
import { useFactline } from "@/lib/store/factline-store";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FetchStatusBadge } from "../labels";
import { SectionHeading } from "../page-header";
import { useDomainBundle } from "../workspace-shell";
import { cn, formatDateTime, shortUrl } from "@/lib/utils";

export function CrawlView({ domainId }: { domainId: string }) {
  const [b, fallback] = useDomainBundle(domainId);
  if (!b) return fallback;
  return (
    <div className="space-y-8">
      {b.run.status === "failed" && <RunFailed b={b} />}
      <Counters b={b} />
      {!!b.run.notes?.length && (
        <section>
          <SectionHeading title="Discovery log" />
          <ul className="space-y-1 text-xs text-muted-foreground">
            {b.run.notes.map((n) => (
              <li key={n}>· {n}</li>
            ))}
          </ul>
        </section>
      )}
      {b.sources.some((s) => s.tier === "T1_owned_web") && <PageTable b={b} />}
    </div>
  );
}

export function RunFailed({ b }: { b: RunBundle }) {
  return (
    <Card className="border-danger/30 bg-danger-muted/40 p-5">
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" />
        <div className="space-y-3">
          <div>
            <h2 className="font-medium">Crawl failed</h2>
            <p className="mt-1 text-sm text-muted-foreground">{b.run.error ?? "The run stopped before any pages were processed."}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Run {b.run.id.slice(0, 8)} · {formatDateTime(b.run.finishedAt ?? b.run.startedAt)} · no claims, issues or facts
              were created.
            </p>
          </div>
          <SampleFallback b={b} />
        </div>
      </div>
    </Card>
  );
}

/** Offer a labelled sample or snapshot run when the live crawl failed. */
function SampleFallback({ b }: { b: RunBundle }) {
  const { state, selectRun } = useFactline();
  const fallback = (state.domains ?? [])
    .flatMap((d) => d.runs.map((r) => ({ d, r })))
    .find(({ r }) => r.status === "complete" && (r.dataMode === "snapshot" || r.dataMode === "sample") && r.id !== b.run.id);
  if (!fallback) return null;
  const label = fallback.r.dataMode === "snapshot" ? "recorded snapshot" : "labelled sample";
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={`/domains/${fallback.d.domain.id}`} onClick={() => selectRun(fallback.d.domain.id, fallback.r.id)}>
          Open the {label} of {fallback.d.domain.hostname} instead
        </Link>
      </Button>
    </div>
  );
}

function Counters({ b }: { b: RunBundle }) {
  const r = b.run;
  const items: { label: string; value: number; hint: string; tone?: string }[] = [
    { label: "Discovered", value: r.pagesDiscovered, hint: "URLs found in the sitemap" },
    { label: "Included", value: r.pagesIncluded, hint: `In scope, within the ${r.pageLimit}-page cap`, tone: "text-ok" },
    { label: "Skipped", value: r.pagesSkipped, hint: "Out of scope, robots.txt, or cap reached (see log)" },
    { label: "Failed", value: r.pagesFailed, hint: "HTTP or parse errors", tone: r.pagesFailed ? "text-danger" : undefined },
    { label: "Processed", value: r.pagesProcessed, hint: "Fetched and sent to extraction" },
    { label: "Claims kept", value: r.claimsExtracted, hint: "Extracted with an excerpt" },
    {
      label: "Claims rejected",
      value: r.claimsRejected,
      hint: "Excerpt not found verbatim in the page text",
      tone: r.claimsRejected ? "text-warn" : undefined,
    },
  ];
  const progress = r.pagesIncluded ? Math.round((r.pagesProcessed / r.pagesIncluded) * 100) : 0;

  return (
    <section>
      <SectionHeading
        title="Crawl progress"
        sub={
          r.dataMode === "sample"
            ? "Sample run: these pages were not fetched by this build. Counts describe the hand-built bundle."
            : "Polite crawl: robots.txt respected, about one request per second, public pages only."
        }
        right={<span className="text-xs tabular-nums text-muted-foreground">{progress}% processed</span>}
      />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4 lg:grid-cols-7">
        {items.map((it) => (
          <div key={it.label} className="bg-card p-3" title={it.hint}>
            <div className="text-[11px] text-muted-foreground">{it.label}</div>
            <div className={cn("mt-1 text-lg font-semibold tabular-nums", it.tone)}>{it.value}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{it.hint}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

const FILTERS: { key: "all" | FetchStatus; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Queued" },
  { key: "fetched", label: "Included" },
  { key: "skipped", label: "Skipped" },
  { key: "failed", label: "Failed" },
];

function PageTable({ b }: { b: RunBundle }) {
  const { openDrawer } = useFactline();
  const [filter, setFilter] = React.useState<"all" | FetchStatus>("all");
  const pages = b.sources.filter((s) => s.tier === "T1_owned_web");
  const shown = pages.filter((s) => filter === "all" || s.fetchStatus === filter);

  return (
    <section>
      <SectionHeading
        title="Pages"
        sub="Only the brand’s own website is crawled. Off-site sources appear as labelled placeholders in Issues."
        right={
          <div className="flex gap-1 rounded-lg border border-border bg-muted p-1">
            {FILTERS.map((f) => {
              const n = f.key === "all" ? pages.length : pages.filter((s) => s.fetchStatus === f.key).length;
              if (f.key === "pending" && !n) return null;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer",
                    filter === f.key && "bg-accent text-foreground",
                  )}
                >
                  {f.label} <span className="tabular-nums">{n}</span>
                </button>
              );
            })}
          </div>
        }
      />
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Status</TableHead>
              <TableHead>Page</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Claims</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Observed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <FetchStatusBadge status={s.fetchStatus} />
                </TableCell>
                <TableCell className="max-w-sm">
                  <button
                    className="block max-w-full truncate text-left font-medium hover:underline cursor-pointer"
                    onClick={() => openDrawer({ kind: "source", domainId: b.domain.id, id: s.id })}
                  >
                    {s.title ?? "Untitled"}
                  </button>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-muted-foreground hover:text-foreground"
                  >
                    {shortUrl(s.url)}
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{s.subtype.replace(/_/g, " ")}</TableCell>
                <TableCell className="text-right tabular-nums">{s.fetchStatus === "fetched" ? s.claimCount : "—"}</TableCell>
                <TableCell className="max-w-xs text-xs text-muted-foreground">{s.statusReason ?? "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(s.observedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}
