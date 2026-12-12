import { Suspense } from "react";
import { IssuesView } from "@/components/factline/views/issues-view";

export default function IssuesPage({ params, searchParams }: PageProps<"/domains/[domainId]/issues">) {
  return (
    <Suspense>
      {Promise.all([params, searchParams]).then(([{ domainId }, sp]) => (
        <IssuesView
          domainId={domainId}
          typeFilter={typeof sp.type === "string" ? sp.type : undefined}
          metricFilter={typeof sp.metric === "string" ? sp.metric : undefined}
        />
      ))}
    </Suspense>
  );
}
