"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import { useFactline } from "@/lib/store/factline-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const { domains, state } = useFactline();
  const router = useRouter();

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
            {domains.map((d) => {
              const b = state.bundles[d.id];
              const open = b.issues.filter((i) => i.status === "open" || i.status === "pending_approval");
              const high = open.filter((i) => i.severity === "high").length;
              return (
                <TableRow key={d.id} className="cursor-pointer" onClick={() => router.push(`/domains/${d.id}`)}>
                  <TableCell>
                    <Link href={`/domains/${d.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {d.hostname}
                    </Link>
                    <div className="text-xs text-muted-foreground">{d.brandName}</div>
                  </TableCell>
                  <TableCell>
                    <DataModeBadge mode={b.run.dataMode} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDateTime(b.run.startedAt)}</TableCell>
                  <TableCell>
                    <RunStatusBadge status={b.run.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{b.run.pagesIncluded}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.claims.length}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {open.length}
                    {high > 0 && <span className="ml-1.5 text-xs text-danger">{high} high</span>}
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
        The BrightEdge workspace uses hand-built sample data from the brief and public pages. It is labelled in every
        view. Review decisions are saved in this browser only.
      </p>
    </div>
  );
}

function AddDomainDialog() {
  const { addDomain } = useFactline();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [host, setHost] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  function submit(e: React.FormEvent) {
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
    const id = addDomain(hostname, brand.trim() || hostname.replace(/^www\./, ""));
    setOpen(false);
    setHost("");
    setBrand("");
    setError(null);
    router.push(`/domains/${id}/crawl`);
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
              Factline reads robots.txt and the sitemap, crawls up to 50 public pages at about one request per second, and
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
          {error && <p className="text-xs text-danger">{error}</p>}
          <p className="rounded-md border border-warn/30 bg-warn-muted p-2.5 text-xs text-warn">
            The live crawler is not connected in this build. The domain will be added with a failed run so you can see the
            failure state.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" size="sm" disabled={!host.trim()}>
              Start crawl
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
