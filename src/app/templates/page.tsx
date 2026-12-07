import { Suspense } from "react";
import { Gallery } from "@/components/template/Gallery";

export default function Page() {
  return (
    <Suspense>
      <Gallery />
    </Suspense>
  );
}
