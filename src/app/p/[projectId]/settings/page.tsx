import { AdminOnly } from "@/components/app/Shell";
import { Suspense } from "react";
import { ProjectSettings } from "@/components/app/ProjectSettings";

async function Content({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <AdminOnly>
      <ProjectSettings projectId={projectId} />
    </AdminOnly>
  );
}

export default function Page({ params }: { params: Promise<{ projectId: string }> }) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}
