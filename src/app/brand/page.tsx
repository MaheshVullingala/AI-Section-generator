import { MakerOnly } from "@/components/app/Shell";
import { BrandLibrary } from "@/components/app/BrandLibrary";

export default function Page() {
  return (
    <MakerOnly>
      <BrandLibrary />
    </MakerOnly>
  );
}
