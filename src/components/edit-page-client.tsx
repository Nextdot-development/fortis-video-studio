"use client";

import { useParams } from "next/navigation";
import { EditOverview } from "@/components/edit-overview";

export function EditPageClient() {
  const { id } = useParams<{ id: string }>();
  return <EditOverview id={id} />;
}
