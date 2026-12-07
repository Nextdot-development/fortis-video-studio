import { redirect } from "next/navigation";

/** New edit opens as a sheet over the dashboard. */
export default function NewEditPage() {
  redirect("/?new=1");
}
