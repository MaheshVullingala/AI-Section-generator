"use client";
import { Shell } from "../app/Shell";
import { PdfStudio } from "./PdfStudio";

/** The PDF to HTML page. */
export function PdfPage() {
  return (
    <Shell crumbs={[{ label: "PDF to HTML" }]} wide>
      <div className="mx-auto max-w-[1500px] px-4 py-8 sm:px-6">
        <h1 className="mb-4 text-3xl font-bold text-slate-900">PDF to HTML</h1>
        <PdfStudio />
      </div>
    </Shell>
  );
}
