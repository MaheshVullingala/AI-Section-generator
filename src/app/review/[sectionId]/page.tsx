import { Suspense } from "react";
import { AdminOnly } from "@/components/app/Shell";
import { ReviewSection } from "@/components/template/ReviewSection";

async function Content({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  return (
    <AdminOnly>
      <ReviewSection sectionId={sectionId} />
    </AdminOnly>
  );
}

export default function Page({ params }: { params: Promise<{ sectionId: string }> }) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}
