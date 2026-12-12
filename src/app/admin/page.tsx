import { AdminPage } from "@/components/app/AdminPage";
import { AdminOnly } from "@/components/app/Shell";

export default function Page() {
  return (
    <AdminOnly>
      <AdminPage />
    </AdminOnly>
  );
}
