import { AdminOnly } from "@/components/app/Shell";
import { BrandLibrary } from "@/components/app/BrandLibrary";

export default function Page() {
  return (
    <AdminOnly>
      <BrandLibrary />
    </AdminOnly>
  );
}
