import { Suspense } from "react";
import { MakerOnly } from "@/components/app/Shell";
import { KitStudio } from "@/components/kit/KitStudio";

async function Content({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <MakerOnly>
      <KitStudio projectId={projectId} />
    </MakerOnly>
  );
}

export default function Page({ params }: { params: Promise<{ projectId: string }> }) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}
