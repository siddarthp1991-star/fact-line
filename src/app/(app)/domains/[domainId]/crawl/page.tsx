import { Suspense } from "react";
import { CrawlView } from "@/components/factline/views/crawl-view";

export default function CrawlPage({ params }: PageProps<"/domains/[domainId]/crawl">) {
  return <Suspense>{params.then(({ domainId }) => <CrawlView domainId={domainId} />)}</Suspense>;
}
