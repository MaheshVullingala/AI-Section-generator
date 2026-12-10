import { Suspense } from "react";
import { PdfPage } from "@/components/pdf/PdfPage";

export default function Page() {
  return (
    <Suspense>
      <PdfPage />
    </Suspense>
  );
}
