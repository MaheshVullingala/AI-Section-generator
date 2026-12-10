import { Suspense } from "react";
import { ImageStudio } from "@/components/app/ImageStudio";

export default function Page() {
  return (
    <Suspense>
      <ImageStudio />
    </Suspense>
  );
}
