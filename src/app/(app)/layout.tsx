import { Suspense } from "react";
import Link from "next/link";
import { FactlineProvider } from "@/lib/store/factline-store";
import { Logo, Sidebar, SidebarFallback } from "@/components/factline/sidebar";
import { EvidenceDrawer } from "@/components/factline/evidence-drawer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <FactlineProvider>
      <TooltipProvider delayDuration={150}>
        <div className="flex min-h-screen">
          <Suspense fallback={<SidebarFallback />}>
            <Sidebar />
          </Suspense>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 items-center border-b border-border px-4 md:hidden">
              <Link href="/">
                <Logo />
              </Link>
            </header>
            <main className="flex-1">{children}</main>
          </div>
        </div>
        <Suspense>
          <EvidenceDrawer />
        </Suspense>
        <Toaster theme="dark" position="bottom-right" />
      </TooltipProvider>
    </FactlineProvider>
  );
}
