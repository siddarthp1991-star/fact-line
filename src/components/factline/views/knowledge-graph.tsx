"use client";

import * as React from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { RunBundle } from "@/lib/model/types";
import { FAMILY_LABEL, METRIC_BY_KEY, metricLabel } from "@/lib/model/metrics";
import { useFactline } from "@/lib/store/factline-store";
import { displayValue } from "@/lib/review/review";
import { FACT_STATUS, TIER } from "../labels";
import { cn } from "@/lib/utils";

type Kind = "brand" | "fact" | "claim" | "source";
type FLData = {
  kind: Kind;
  title: string;
  sub?: string;
  color: string;
  dashed?: boolean;
  flagged?: boolean;
  tag?: string;
};
type FLNode = Node<FLData, "fl">;

function FLNodeView({ data }: NodeProps<FLNode>) {
  return (
    <div
      className={cn(
        "w-[210px] cursor-pointer rounded-md border bg-card px-3 py-2 text-left shadow-sm transition-colors hover:bg-accent",
        data.kind === "brand" && "w-[150px] text-center",
      )}
      style={{ borderColor: data.color, borderStyle: data.dashed ? "dashed" : "solid", borderLeftWidth: data.kind === "brand" ? 1 : 3 }}
    >
      {data.kind !== "brand" && <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-[#3a3b40]" />}
      <div className="flex items-center gap-1.5">
        {data.flagged && <span className="size-1.5 shrink-0 rounded-full bg-danger" title="Cited by an open issue" />}
        <div className="truncate text-xs font-medium text-foreground">{data.title}</div>
      </div>
      {data.sub && <div className="mt-0.5 truncate text-[10px] text-muted-foreground">{data.sub}</div>}
      {data.tag && (
        <div className="mt-1 text-[10px] font-medium" style={{ color: data.color }}>
          {data.tag}
        </div>
      )}
      {data.kind !== "source" && <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-[#3a3b40]" />}
    </div>
  );
}

const nodeTypes = { fl: FLNodeView };

const COL = { brand: 0, fact: 230, claim: 520, source: 810 };
const ROW = 66;
const MAX_CLAIMS_PER_FACT = 12;

function buildGraph(b: RunBundle, showOffsite: boolean): { nodes: FLNode[]; edges: Edge[] } {
  const srcById = new Map(b.sources.map((s) => [s.id, s]));
  const openClaimIds = new Set(b.issues.filter((i) => i.status === "open").flatMap((i) => i.claimIds));
  const claims = b.claims.filter((c) => showOffsite || srcById.get(c.sourceId)?.tier === "T1_owned_web");

  const familyOrder = Object.keys(FAMILY_LABEL);
  const facts = b.facts
    .filter((f) => claims.some((c) => c.metricKey === f.metricKey))
    .sort(
      (x, y) =>
        familyOrder.indexOf(METRIC_BY_KEY[x.metricKey]?.family ?? "") - familyOrder.indexOf(METRIC_BY_KEY[y.metricKey]?.family ?? ""),
    );

  const nodes: FLNode[] = [];
  const edges: Edge[] = [];
  let row = 0;
  const claimY = new Map<string, number>();

  for (const f of facts) {
    const all = claims.filter((c) => c.metricKey === f.metricKey);
    // Long lists (integrations, capabilities) show flagged claims first and a "+N more" node
    const fc = all.length > MAX_CLAIMS_PER_FACT
      ? [...all.filter((c) => openClaimIds.has(c.id)), ...all.filter((c) => !openClaimIds.has(c.id))].slice(0, MAX_CLAIMS_PER_FACT)
      : all;
    const startRow = row;
    for (const c of fc) {
      const s = srcById.get(c.sourceId)!;
      const y = row * ROW;
      claimY.set(c.id, y);
      nodes.push({
        id: `c:${c.id}`,
        type: "fl",
        position: { x: COL.claim, y },
        data: {
          kind: "claim",
          title: c.valueRaw,
          sub: `“${c.excerpt}”`,
          color: TIER[s.tier].color,
          dashed: s.fetchStatus === "mocked" || c.claimType === "opinion",
          flagged: openClaimIds.has(c.id),
          tag:
            c.claimType === "opinion"
              ? "Opinion · not compared"
              : c.temporalState === "historical"
                ? "Historical"
                : c.temporalState === "possibly_stale"
                  ? "Possibly stale"
                  : undefined,
        },
      });
      const flagged = openClaimIds.has(c.id);
      edges.push({
        id: `e:f-${c.id}`,
        source: `f:${f.metricKey}`,
        target: `c:${c.id}`,
        style: { stroke: flagged ? "var(--danger)" : "#3a3b40", strokeWidth: flagged ? 1.5 : 1 },
      });
      row++;
    }
    if (all.length > fc.length) {
      nodes.push({
        id: `more:${f.metricKey}`,
        type: "fl",
        position: { x: COL.claim, y: row * ROW },
        data: { kind: "claim", title: `+${all.length - fc.length} more claims`, sub: "Open the Issues tab or the fact sheet to see them all", color: "#3a3b40", dashed: true },
      });
      edges.push({ id: `e:more-${f.metricKey}`, source: `f:${f.metricKey}`, target: `more:${f.metricKey}`, style: { stroke: "#2c2d31" } });
      row++;
    }
    const fy = ((startRow + row - 1) / 2) * ROW;
    const st = FACT_STATUS[f.status];
    nodes.push({
      id: `f:${f.metricKey}`,
      type: "fl",
      position: { x: COL.fact, y: fy },
      data: {
        kind: "fact",
        title: metricLabel(f.metricKey),
        sub:
          f.status === "disputed"
            ? `${f.competingValues.length} values`
            : f.status === "not_found"
              ? "Not found"
              : displayValue(f.valueNum, f.valueText, f.qualifier),
        color: st.color,
        tag: st.label,
      },
    });
    edges.push({ id: `e:b-${f.metricKey}`, source: "brand", target: `f:${f.metricKey}`, style: { stroke: "#2c2d31" } });
    row += 0.4; // gap between metric groups
  }

  // Sources: ordered by first claim, spread over the same height
  const sources = b.sources.filter((s) => claims.some((c) => c.sourceId === s.id));
  sources.sort((x, y) => {
    const ya = Math.min(...claims.filter((c) => c.sourceId === x.id).map((c) => claimY.get(c.id)!));
    const yb = Math.min(...claims.filter((c) => c.sourceId === y.id).map((c) => claimY.get(c.id)!));
    return ya - yb;
  });
  const height = Math.max(row - 1, 1) * ROW;
  const step = sources.length > 1 ? Math.max(height / (sources.length - 1), ROW) : 0;
  sources.forEach((s, i) => {
    nodes.push({
      id: `s:${s.id}`,
      type: "fl",
      position: { x: COL.source, y: i * step },
      data: {
        kind: "source",
        title: s.title ?? s.url,
        sub: s.url.replace(/^https?:\/\/(www\.)?/, ""),
        color: TIER[s.tier].color,
        dashed: s.fetchStatus === "mocked",
        tag: `${TIER[s.tier].short} · ${TIER[s.tier].label}${s.fetchStatus === "mocked" ? " · mocked" : ""}`,
      },
    });
  });
  for (const c of claims) {
    edges.push({ id: `e:s-${c.id}`, source: `c:${c.id}`, target: `s:${c.sourceId}`, style: { stroke: "#2c2d31" } });
  }

  nodes.push({
    id: "brand",
    type: "fl",
    position: { x: COL.brand, y: height / 2 },
    data: { kind: "brand", title: b.domain.brandName, sub: b.domain.hostname, color: "var(--foreground)" },
  });

  return { nodes, edges };
}

export function KnowledgeGraph({ b }: { b: RunBundle }) {
  const { openDrawer } = useFactline();
  const [showOffsite, setShowOffsite] = React.useState(true);
  const { nodes, edges } = React.useMemo(() => buildGraph(b, showOffsite), [b, showOffsite]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Brand → Fact → Claims → Sources</span>
        <Legend color={TIER.T1_owned_web.color} label="Owned web" />
        <Legend color={TIER.T2_official_offsite.color} label="Official off-site" dashed />
        <Legend color={TIER.T3_third_party.color} label="Third-party" dashed />
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-danger" /> In an open issue
        </span>
        <span>Dashed = mocked or opinion</span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={showOffsite} onChange={(e) => setShowOffsite(e.target.checked)} className="accent-[var(--brand)]" />
          Show off-site placeholders
        </label>
      </div>
      <div className="h-[640px] overflow-hidden rounded-lg border border-border bg-[#0a0b0c]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          forceColorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.12 }}
          minZoom={0.2}
          nodesDraggable
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => {
            const [kind, id] = [n.id.slice(0, 1), n.id.slice(2)];
            if (kind === "c") openDrawer({ kind: "claim", domainId: b.domain.id, id });
            if (kind === "s") openDrawer({ kind: "source", domainId: b.domain.id, id });
            if (kind === "f") openDrawer({ kind: "metric", domainId: b.domain.id, id });
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1f2024" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-3 w-3 rounded-sm border-2" style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }} />
      {label}
    </span>
  );
}
