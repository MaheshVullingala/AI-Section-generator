import { MakerOnly } from "@/components/app/Shell";
import { ReviewQueue } from "@/components/template/ReviewQueue";

export default function Page() {
  return (
    <MakerOnly>
      <ReviewQueue />
    </MakerOnly>
  );
}
