import * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type Tone = "ok" | "warn" | "bad" | "info" | "idle";

const DOT: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", info: "bg-info", idle: "bg-idle" };

type Props = React.ComponentProps<"span"> & { tone?: Tone; busy?: boolean };

/** Outline pill. With a tone it gets a 6 px coloured dot (or a spinner when busy); the label carries the meaning. */
function Badge({ className, tone, busy, children, ...props }: Props) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex h-[22px] w-fit shrink-0 items-center gap-1.5 rounded-sm border bg-card px-2 text-xs font-medium whitespace-nowrap text-foreground tabular-nums",
        className,
      )}
      {...props}
    >
      {busy ? (
        <Loader2 className="size-3 animate-spin text-info" aria-hidden />
      ) : (
        tone && <span className={cn("size-1.5 rounded-full", DOT[tone])} aria-hidden />
      )}
      {children}
    </span>
  );
}

export { Badge };
