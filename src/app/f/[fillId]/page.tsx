import { Suspense } from "react";
import { FillView } from "@/components/template/FillView";

async function Content({ params }: { params: Promise<{ fillId: string }> }) {
  const { fillId } = await params;
  return <FillView fillId={fillId} />;
}

export default function Page({ params }: { params: Promise<{ fillId: string }> }) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}
