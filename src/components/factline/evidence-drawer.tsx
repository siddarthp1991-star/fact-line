"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleCheck, CircleDashed, ExternalLink, Quote, TriangleAlert } from "lucide-react";
import type { Claim, RunBundle, Source } from "@/lib/model/types";
import { METRIC_BY_KEY, metricLabel } from "@/lib/model/metrics";
import { useFactline } from "@/lib/store/factline-store";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import {
  Confidence,
  FactStatusBadge,
  FetchStatusBadge,
  formatAsOf,
  IssueStatusBadge,
  IssueTypeBadge,
  MockedBadge,
  TemporalBadge,
  TierBadge,
} from "./labels";
import { formatDate, formatDateTime } from "@/lib/utils";

export function EvidenceDrawer() {
  const { state, closeDrawer, bundle } = useFactline();
  const pathname = usePathname();
  const target = state.drawer;

  // Close when the route changes (the drawer lives in the persistent app layout).
  const lastPath = React.useRef(pathname);
  React.useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      closeDrawer();
    }
  }, [pathname, closeDrawer]);

  const b = target ? bundle(target.domainId) : undefined;

  return (
    <Sheet open={!!target && !!b} onOpenChange={(o) => !o && closeDrawer()}>
      <SheetContent className="overflow-y-auto">
        {target && b && target.kind === "claim" && <ClaimView b={b} claimId={target.id} />}
        {target && b && target.kind === "source" && <SourceView b={b} sourceId={target.id} />}
        {target && b && target.kind === "metric" && <MetricView b={b} metricKey={target.id} />}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{children}</h3>;
}

export function VerifiedFlag({ claim, mode }: { claim: Claim; mode: RunBundle["run"]["dataMode"] }) {
  if (claim.excerptVerified)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ok">
        <CircleCheck className="size-3.5" /> Excerpt found verbatim in fetched page
      </span>
    );
  if (mode === "sample")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-warn">
        <CircleDashed className="size-3.5" /> Not verified (sample data, page not fetched)
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-xs text-danger">
      <TriangleAlert className="size-3.5" /> Excerpt not found in page text
    </span>
  );
}

function Excerpt({ claim }: { claim: Claim }) {
  return (
    <blockquote className="relative rounded-md border border-border bg-muted/60 p-3 pl-9 text-sm leading-relaxed">
      <Quote className="absolute top-3 left-3 size-4 text-muted-foreground" />
      {claim.excerpt}
    </blockquote>
  );
}

function SourceLink({ source }: { source: Source }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 break-all text-brand hover:underline"
    >
      {source.url}
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

function ClaimView({ b, claimId }: { b: RunBundle; claimId: string }) {
  const { openDrawer } = useFactline();
  const claim = b.claims.find((c) => c.id === claimId);
  if (!claim) return <Missing />;
  const source = b.sources.find((s) => s.id === claim.sourceId)!;
  const metric = METRIC_BY_KEY[claim.metricKey];
  const issues = b.issues.filter((i) => i.claimIds.includes(claim.id));

  return (
    <>
      <SheetHeader className="pr-10">
        <div className="flex flex-wrap items-center gap-1.5">
          <TierBadge tier={source.tier} />
          {source.fetchStatus === "mocked" && <MockedBadge />}
          {claim.claimType === "opinion" && <Badge variant="muted">Opinion · not compared</Badge>}
        </div>
        <SheetTitle>
          {metricLabel(claim.metricKey)}: <span className="tabular-nums">{claim.valueRaw}</span>
        </SheetTitle>
        <SheetDescription>{claim.claimText}</SheetDescription>
      </SheetHeader>

      <div className="space-y-6 p-5">
        <section className="space-y-2">
          <SectionTitle>What the page says (verbatim)</SectionTitle>
          <Excerpt claim={claim} />
          <VerifiedFlag claim={claim} mode={b.run.dataMode} />
        </section>

        <section>
          <SectionTitle>Where</SectionTitle>
          <dl>
            <Row label="Page">
              <button
                className="text-left hover:underline cursor-pointer"
                onClick={() => openDrawer({ kind: "source", domainId: b.domain.id, id: source.id })}
              >
                {source.title ?? "Untitled page"}
              </button>
            </Row>
            <Row label="URL">
              <SourceLink source={source} />
            </Row>
            <Row label="Section heading">{claim.sectionHeading ?? "—"}</Row>
            <Row label="Observed">{source.fetchStatus === "mocked" ? "Not fetched (mocked)" : formatDateTime(source.observedAt)}</Row>
            <Row label="Page date">{source.statedDate ? formatDate(source.statedDate) : "Not shown on page"}</Row>
          </dl>
        </section>

        <section>
          <SectionTitle>Extraction</SectionTitle>
          <dl>
            <Row label="Subject">{claim.subject}</Row>
            <Row label="Metric">
              <span className="font-mono text-xs">{claim.metricKey}</span>
            </Row>
            <Row label="Value">
              {claim.valueRaw}
              {claim.qualifier !== "exact" && <span className="text-muted-foreground"> · qualifier “{claim.qualifier}”</span>}
            </Row>
            <Row label="Scope terms">{claim.scopeTerms.length ? claim.scopeTerms.join(", ") : "—"}</Row>
            <Row label="Claim type">{claim.claimType === "fact" ? "Fact" : "Opinion (linked, never compared)"}</Row>
            <Row label="As of">
              {formatAsOf(claim.asOf)}
              <span className="text-muted-foreground"> · basis: {claim.asOfBasis}</span>
            </Row>
            <Row label="Temporal state">
              <TemporalBadge state={claim.temporalState} />
            </Row>
            <Row label="Confidence">
              <Confidence value={claim.extractionConfidence} />
            </Row>
          </dl>
        </section>

        {metric && (
          <section>
            <SectionTitle>Metric definition</SectionTitle>
            <p className="text-sm text-muted-foreground">{metric.definition}</p>
          </section>
        )}

        <section>
          <SectionTitle>Issues that cite this claim</SectionTitle>
          {issues.length ? (
            <ul className="space-y-2">
              {issues.map((i) => (
                <li key={i.id}>
                  <Link
                    href={`/domains/${b.domain.id}/issues#${i.id}`}
                    className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-accent/40"
                  >
                    <IssueTypeBadge type={i.type} />
                    <span className="flex-1">{i.title}</span>
                    <IssueStatusBadge status={i.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None. Nothing on the crawled pages contradicts it.</p>
          )}
        </section>
      </div>
    </>
  );
}

function ClaimList({ b, claims }: { b: RunBundle; claims: Claim[] }) {
  const { openDrawer } = useFactline();
  if (!claims.length) return <p className="text-sm text-muted-foreground">No claims.</p>;
  return (
    <ul className="space-y-2">
      {claims.map((c) => {
        const s = b.sources.find((x) => x.id === c.sourceId)!;
        return (
          <li key={c.id}>
            <button
              onClick={() => openDrawer({ kind: "claim", domainId: b.domain.id, id: c.id })}
              className="w-full space-y-1.5 rounded-md border border-border p-3 text-left hover:bg-accent/40 cursor-pointer"
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium tabular-nums">{c.valueRaw}</span>
                <span className="text-muted-foreground">{metricLabel(c.metricKey)}</span>
                <span className="ml-auto flex gap-1">
                  <TierBadge tier={s.tier} />
                  {c.temporalState !== "current" && <TemporalBadge state={c.temporalState} />}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">“{c.excerpt}”</p>
              <p className="truncate text-xs text-muted-foreground">{s.title}</p>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SourceView({ b, sourceId }: { b: RunBundle; sourceId: string }) {
  const source = b.sources.find((s) => s.id === sourceId);
  if (!source) return <Missing />;
  return (
    <>
      <SheetHeader className="pr-10">
        <div className="flex flex-wrap items-center gap-1.5">
          <TierBadge tier={source.tier} />
          <FetchStatusBadge status={source.fetchStatus} />
        </div>
        <SheetTitle>{source.title ?? "Untitled page"}</SheetTitle>
        <SheetDescription className="break-all">{source.url}</SheetDescription>
      </SheetHeader>
      <div className="space-y-6 p-5">
        <dl>
          <Row label="URL">
            <SourceLink source={source} />
          </Row>
          <Row label="Type">{source.subtype.replace(/_/g, " ")}</Row>
          <Row label="Status reason">{source.statusReason ?? "—"}</Row>
          <Row label="Observed">{formatDateTime(source.observedAt)}</Row>
          <Row label="Page date">{source.statedDate ? formatDate(source.statedDate) : "Not shown on page"}</Row>
        </dl>
        <section>
          <SectionTitle>Claims from this page ({source.claimCount})</SectionTitle>
          <ClaimList b={b} claims={b.claims.filter((c) => c.sourceId === source.id)} />
        </section>
      </div>
    </>
  );
}

function MetricView({ b, metricKey }: { b: RunBundle; metricKey: string }) {
  const metric = METRIC_BY_KEY[metricKey];
  const fact = b.facts.find((f) => f.metricKey === metricKey);
  const claims = b.claims.filter((c) => c.metricKey === metricKey);
  return (
    <>
      <SheetHeader className="pr-10">
        {fact && (
          <div>
            <FactStatusBadge status={fact.status} />
          </div>
        )}
        <SheetTitle>{metricLabel(metricKey)}</SheetTitle>
        <SheetDescription>{metric?.definition}</SheetDescription>
      </SheetHeader>
      <div className="space-y-6 p-5">
        {fact?.definition && fact.status === "canonical" && fact.definition !== metric?.definition && (
          <section>
            <SectionTitle>Approved definition</SectionTitle>
            <p className="text-sm">{fact.definition}</p>
          </section>
        )}
        <section>
          <SectionTitle>Every claim for this metric ({claims.length})</SectionTitle>
          <ClaimList b={b} claims={claims} />
        </section>
      </div>
    </>
  );
}

function Missing() {
  return (
    <SheetHeader>
      <SheetTitle>Not found</SheetTitle>
      <SheetDescription>This item is not part of the current run.</SheetDescription>
    </SheetHeader>
  );
}
