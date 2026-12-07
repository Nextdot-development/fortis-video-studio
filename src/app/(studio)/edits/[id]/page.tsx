import { Suspense } from "react";
import { EditPageClient } from "@/components/edit-page-client";
import { EditSkeleton } from "@/components/edit-overview";

export default function EditPage() {
  return (
    <Suspense fallback={<EditSkeleton />}>
      <EditPageClient />
    </Suspense>
  );
}
