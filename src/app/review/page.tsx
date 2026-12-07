import { AdminOnly } from "@/components/app/Shell";
import { ReviewQueue } from "@/components/template/ReviewQueue";

export default function Page() {
  return (
    <AdminOnly>
      <ReviewQueue />
    </AdminOnly>
  );
}
