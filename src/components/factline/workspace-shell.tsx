"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import type { RunBundle } from "@/lib/model/types";
import { useFactline } from "@/lib/store/factline-store";
import { Skeleton } from "@/components/ui/skeleton";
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
  const { bundle, state } = useFactline();
  const b = bundle(domainId);
  if (b) return [b, null];
  if (!state.ready) return [undefined, <WorkspaceSkeleton key="s" />];
  return [
    undefined,
    <div key="nf" className="mx-auto max-w-6xl px-4 py-16 text-center md:px-8">
      <p className="text-sm text-muted-foreground">This domain is not in this browser’s workspace.</p>
      <Link href="/" className="mt-2 inline-block text-sm text-brand hover:underline">
        Back to domains
      </Link>
    </div>,
  ];
}

export function WorkspaceShell({ domainId, children }: { domainId: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [b, fallback] = useDomainBundle(domainId);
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
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</div>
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
