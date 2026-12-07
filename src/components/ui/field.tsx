import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Props = {
  label: ReactNode;
  htmlFor?: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  children: ReactNode;
};

/** Label above (8 px gap), hint or error below (6 px gap). Stack fields with `space-y-4`. */
export function Field({ label, htmlFor, optional, hint, error, className, children }: Props) {
  return (
    <div className={cn("flex flex-col", className)}>
      <Label htmlFor={htmlFor} className="mb-2">
        {label}
        {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
      </Label>
      {children}
      {error ? (
        <p className="mt-1.5 text-13 text-destructive-hover">{error}</p>
      ) : (
        hint && <p className="mt-1.5 text-13 text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}
