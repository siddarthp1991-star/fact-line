import { Suspense } from "react";
import { OverviewView } from "@/components/factline/views/overview-view";

export default function OverviewPage({ params }: PageProps<"/domains/[domainId]">) {
  return <Suspense>{params.then(({ domainId }) => <OverviewView domainId={domainId} />)}</Suspense>;
}
