import { Suspense } from "react";
import { MakerOnly } from "@/components/app/Shell";
import { ReviewSection } from "@/components/template/ReviewSection";

async function Content({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  return (
    <MakerOnly>
      <ReviewSection sectionId={sectionId} />
    </MakerOnly>
  );
}

export default function Page({ params }: { params: Promise<{ sectionId: string }> }) {
  return (
    <Suspense>
      <Content params={params} />
    </Suspense>
  );
}
