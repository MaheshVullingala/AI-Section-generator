import { redirect } from "next/navigation";

/** Old address of the thumbnail tool, kept for shared links. */
export default function Page() {
  redirect("/images?tab=thumbnails");
}
