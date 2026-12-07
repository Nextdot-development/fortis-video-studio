import { cn } from "@/lib/utils";

/** Grey block shaped like the content that is loading; pulses to half opacity every 1.5 s. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden className={cn("animate-skeleton rounded-xs bg-muted", className)} {...props} />;
}

export { Skeleton };
