import { Suspense } from "react";
import { VisualizerView } from "@/components/factline/views/visualizer-view";

export default function VisualizerPage({ params }: PageProps<"/domains/[domainId]/visualizer">) {
  return <Suspense>{params.then(({ domainId }) => <VisualizerView domainId={domainId} />)}</Suspense>;
}
