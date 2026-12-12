"use client";

import type { Claim, RunBundle } from "@/lib/model/types";
import { FAMILY_LABEL, METRIC_BY_KEY, metricLabel } from "@/lib/model/metrics";
import { useFactline } from "@/lib/store/factline-store";
import { Card } from "@/components/ui/card";
import { FactStatusBadge, formatAsOf, TIER } from "../labels";

/** Decimal year from a partial ISO date ("2007" → 2007.0, "2024-09-05" → 2024.67). */
function toYear(asOf: string): number | null {
  const m = asOf.match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) - 1 : 0;
  const d = m[3] ? Number(m[3]) - 1 : 0;
  return y + (mo + d / 31) / 12;
}

function Chip({ b, c }: { b: RunBundle; c: Claim }) {
  const { openDrawer } = useFactline();
  const s = b.sources.find((x) => x.id === c.sourceId)!;
  const color = TIER[s.tier].color;
  return (
    <button
      onClick={() => openDrawer({ kind: "claim", domainId: b.domain.id, id: c.id })}
      title={`${c.valueRaw} — ${s.title}\n${formatAsOf(c.asOf, c.asOfBasis)}`}
      className="max-w-[140px] truncate rounded-full border bg-card px-2 py-0.5 text-[11px] tabular-nums hover:bg-accent cursor-pointer"
      style={{
        borderColor: color,
        borderStyle: c.asOfBasis === "inferred" || s.fetchStatus === "mocked" ? "dashed" : "solid",
        color: c.temporalState === "historical" ? "var(--muted-foreground)" : undefined,
      }}
    >
      {c.valueRaw}
    </button>
  );
}

export function Timeline({ b }: { b: RunBundle }) {
  const claims = b.claims.filter((c) => c.claimType === "fact");
  const familyOrder = Object.keys(FAMILY_LABEL);
  const metrics = [...new Set(claims.map((c) => c.metricKey))].sort(
    (x, y) =>
      familyOrder.indexOf(METRIC_BY_KEY[x]?.family ?? "") - familyOrder.indexOf(METRIC_BY_KEY[y]?.family ?? "") ||
      metricLabel(x).localeCompare(metricLabel(y)),
  );

  const years = claims.map((c) => (c.asOf ? toYear(c.asOf) : null)).filter((y): y is number => y !== null);
  const min = years.length ? Math.floor(Math.min(...years)) : 2020;
  const max = years.length ? Math.max(Math.ceil(Math.max(...years)), min + 1) : 2027;
  const span = max - min;
  const ticks: number[] = [];
  const tickStep = span > 12 ? 4 : span > 6 ? 2 : 1;
  for (let y = min; y <= max; y += tickStep) ticks.push(y);

  const dated = claims.filter((c) => c.asOf && toYear(c.asOf) !== null).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">One row per metric, placed on the date the source states</span>
        <span>
          {dated} of {claims.length} claims carry a date. The rest sit in the Undated lane: dates are never guessed.
        </span>
        <span>Dashed = inferred date or mocked source</span>
      </div>
      <Card className="overflow-x-auto">
        <div className="min-w-[860px]">
          {/* Axis */}
          <div className="grid grid-cols-[200px_1fr_220px] border-b border-border text-[11px] text-muted-foreground">
            <div className="px-3 py-2">Metric</div>
            <div className="relative h-8">
              {ticks.map((t) => (
                <span key={t} className="absolute top-2 -translate-x-1/2 tabular-nums" style={{ left: `${((t - min) / span) * 92 + 4}%` }}>
                  {t}
                </span>
              ))}
            </div>
            <div className="border-l border-border px-3 py-2">Undated</div>
          </div>
          {metrics.map((key) => {
            const mc = claims.filter((c) => c.metricKey === key);
            const fact = b.facts.find((f) => f.metricKey === key);
            const datedClaims = mc.filter((c) => c.asOf && toYear(c.asOf) !== null);
            const undated = mc.filter((c) => !c.asOf || toYear(c.asOf) === null);
            // Stack chips that land on the same position
            const slots = new Map<number, number>();
            const placed = datedClaims.map((c) => {
              const pos = Math.round(((toYear(c.asOf!)! - min) / span) * 92 + 4);
              const n = slots.get(pos) ?? 0;
              slots.set(pos, n + 1);
              return { c, pos, n };
            });
            const stack = Math.max(1, ...slots.values());
            return (
              <div key={key} className="grid grid-cols-[200px_1fr_220px] border-b border-border last:border-0">
                <div className="space-y-1 px-3 py-2.5">
                  <div className="text-sm">{metricLabel(key)}</div>
                  {fact && <FactStatusBadge status={fact.status} />}
                </div>
                <div className="relative" style={{ minHeight: 16 + stack * 24 }}>
                  {ticks.map((t) => (
                    <span
                      key={t}
                      className="absolute inset-y-0 w-px bg-border/60"
                      style={{ left: `${((t - min) / span) * 92 + 4}%` }}
                    />
                  ))}
                  {placed.map(({ c, pos, n }) => (
                    <div key={c.id} className="absolute -translate-x-1/2" style={{ left: `${pos}%`, top: 8 + n * 24 }}>
                      <Chip b={b} c={c} />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap content-start gap-1.5 border-l border-border bg-muted/30 px-3 py-2.5">
                  {undated.map((c) => (
                    <Chip key={c.id} b={b} c={c} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
