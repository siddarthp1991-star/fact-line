"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Globe, RotateCcw } from "lucide-react";
import { useFactline } from "@/lib/store/factline-store";
import { CURRENT_USER } from "@/lib/review/review";
import { cn } from "@/lib/utils";

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
      <span className="grid size-6 place-items-center rounded-md bg-brand text-[11px] font-bold text-white">F</span>
      Factline
    </span>
  );
}

export function Sidebar() {
  const { domains, state, reset } = useFactline();
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
      <div className="flex h-14 items-center border-b border-sidebar-border px-4">
        <Link href="/">
          <Logo />
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 text-sm">
        <Link
          href="/"
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
            pathname === "/" && "bg-sidebar-accent text-foreground",
          )}
        >
          <Globe className="size-4" />
          Domains
        </Link>

        <div className="mt-4 px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Workspaces
        </div>
        {domains.map((d) => {
          const active = pathname.startsWith(`/domains/${d.id}`);
          const run = state.bundles[d.id]?.run;
          return (
            <Link
              key={d.id}
              href={`/domains/${d.id}`}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                active && "bg-sidebar-accent text-foreground",
              )}
            >
              <span className="truncate">{d.hostname}</span>
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  run?.status === "failed" ? "bg-danger" : run?.dataMode === "live" ? "bg-ok" : "bg-warn",
                )}
                title={run?.status === "failed" ? "Last run failed" : run?.dataMode === "sample" ? "Sample data" : "Live"}
              />
            </Link>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-sidebar-border p-3 text-xs text-muted-foreground">
        <div className="truncate" title="Sign-in arrives in a later build step">
          Signed in as <span className="text-foreground">{CURRENT_USER}</span>
        </div>
        <button
          onClick={() => {
            if (window.confirm("Reset all review decisions and added domains in this browser?")) reset();
          }}
          className="flex items-center gap-1.5 hover:text-foreground cursor-pointer"
        >
          <RotateCcw className="size-3" />
          Reset local review state
        </button>
        <div className="pt-1 text-[11px]">Built by Siddarth Prabakaran</div>
      </div>
    </aside>
  );
}

export function SidebarFallback() {
  return <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar md:block" />;
}
