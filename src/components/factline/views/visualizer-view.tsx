"use client";

import dynamic from "next/dynamic";
import { useDomainBundle } from "../workspace-shell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { RunFailed } from "./crawl-view";
import { Timeline } from "./timeline";

// React Flow measures the DOM, so render it on the client only.
const KnowledgeGraph = dynamic(() => import("./knowledge-graph").then((m) => m.KnowledgeGraph), {
  ssr: false,
  loading: () => <Skeleton className="h-[640px] w-full" />,
});

export function VisualizerView({ domainId }: { domainId: string }) {
  const [b, fallback] = useDomainBundle(domainId);
  if (!b) return fallback;
  if (b.run.status === "failed") return <RunFailed b={b} />;
  return (
    <Tabs defaultValue="graph">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="graph">Knowledge graph</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
        </TabsList>
        <p className="text-xs text-muted-foreground">Click any claim, page or fact to open its evidence.</p>
      </div>
      <TabsContent value="graph">
        <KnowledgeGraph b={b} />
      </TabsContent>
      <TabsContent value="timeline">
        <Timeline b={b} />
      </TabsContent>
    </Tabs>
  );
}
