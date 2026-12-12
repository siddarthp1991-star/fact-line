import { Suspense } from "react";
import { WorkspaceShell, WorkspaceSkeleton } from "@/components/factline/workspace-shell";

export default function DomainLayout({ children, params }: LayoutProps<"/domains/[domainId]">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      {params.then(({ domainId }) => (
        <WorkspaceShell domainId={domainId}>{children}</WorkspaceShell>
      ))}
    </Suspense>
  );
}
