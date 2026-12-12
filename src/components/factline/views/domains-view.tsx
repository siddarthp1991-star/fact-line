"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import { useFactline } from "@/lib/store/factline-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataModeBadge, RunStatusBadge } from "../labels";
import { PageHeader } from "../page-header";
import { formatDateTime } from "@/lib/utils";

export function DomainsView() {
  const { state } = useFactline();
  const router = useRouter();
  const rows = state.domains;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-8">
      <PageHeader
        title="Domains"
        description="Websites you maintain facts for. Each crawl creates a new run; open a domain to review its claims and issues."
        actions={<AddDomainDialog />}
      />

      <div className="mt-6 rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Domain</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Last run</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Pages</TableHead>
              <TableHead className="text-right">Claims</TableHead>
              <TableHead className="text-right">Open issues</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null &&
              Array.from({ length: 2 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={8}>
                    <Skeleton className="h-8" />
                  </TableCell>
                </TableRow>
              ))}
            {rows?.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                  {state.domainsError ? `Could not load domains: ${state.domainsError}` : "No domains yet. Add one to start a crawl."}
                </TableCell>
              </TableRow>
            )}
            {rows?.map(({ domain: d, runs, openIssues, highIssues, claims }) => {
              const latest = runs.find((r) => r.id === d.latestRunId) ?? runs[0];
              if (!latest) return null;
              return (
                <TableRow key={d.id} className="cursor-pointer" onClick={() => router.push(`/domains/${d.id}`)}>
                  <TableCell>
                    <Link href={`/domains/${d.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {d.hostname}
                    </Link>
                    <div className="text-xs text-muted-foreground">{d.brandName}</div>
                  </TableCell>
                  <TableCell>
                    <DataModeBadge mode={latest.dataMode} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(latest.startedAt)}
                    {runs.length > 1 && <div className="text-xs">{runs.length} runs</div>}
                  </TableCell>
                  <TableCell>
                    <RunStatusBadge status={latest.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{latest.pagesIncluded}</TableCell>
                  <TableCell className="text-right tabular-nums">{claims}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {openIssues}
                    {highIssues > 0 && <span className="ml-1.5 text-xs text-danger">{highIssues} high</span>}
                  </TableCell>
                  <TableCell>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        Runs marked “Sample data” are hand-built from the brief and public pages, not crawled; they are labelled in every
        view. Live runs crawl up to 100 public pages and keep every earlier run for comparison.
      </p>
    </div>
  );
}

function AddDomainDialog() {
  const { startCrawl } = useFactline();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [host, setHost] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [seeds, setSeeds] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let hostname: string;
    try {
      hostname = new URL(host.includes("://") ? host : `https://${host}`).hostname;
    } catch {
      setError("Enter a domain such as www.example.com");
      return;
    }
    if (!hostname.includes(".")) {
      setError("Enter a domain such as www.example.com");
      return;
    }
    setBusy(true);
    try {
      const { domainId } = await startCrawl(
        hostname,
        brand.trim(),
        seeds.split(/\s+/).map((s) => s.trim()).filter(Boolean),
      );
      setOpen(false);
      setHost("");
      setBrand("");
      setSeeds("");
      setError(null);
      router.push(`/domains/${domainId}/crawl`);
    } catch (err) {
      setError((err as Error).message);
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <Plus /> Add domain
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a domain</DialogTitle>
            <DialogDescription>
              Factline reads robots.txt and the sitemap, crawls up to 100 public pages at about one request per second, and
              extracts claims with verbatim evidence.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="host">Domain</Label>
            <Input id="host" placeholder="www.example.com" value={host} onChange={(e) => setHost(e.target.value)} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="brand">Brand name</Label>
            <Input id="brand" placeholder="Example Inc." value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="seeds">
              Extra pages <span className="text-muted-foreground">(optional, one URL per line)</span>
            </Label>
            <Textarea
              id="seeds"
              rows={3}
              placeholder="https://www.example.com/about/leadership/ceo"
              value={seeds}
              onChange={(e) => setSeeds(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">For pages missing from the sitemap, such as individual bios.</p>
          </div>
          {error && <p className="text-xs text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" size="sm" disabled={!host.trim() || busy}>
              {busy ? "Starting…" : "Start crawl"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
