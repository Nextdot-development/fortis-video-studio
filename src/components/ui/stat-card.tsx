import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

type Props = { label: string; value: number | null; sub?: ReactNode };

export function StatCard({ label, value, sub }: Props) {
  return (
    <div className="rounded-lg border bg-card px-6 py-5 shadow-sm">
      <p className="text-sm font-medium">{label}</p>
      {value === null ? (
        <Skeleton className="mt-2 h-8 w-12" />
      ) : (
        <p className="mt-2 text-2xl leading-8 font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      )}
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 @c3:grid-cols-3">{children}</div>;
}
